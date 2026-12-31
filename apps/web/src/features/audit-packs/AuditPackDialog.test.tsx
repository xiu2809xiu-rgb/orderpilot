import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { axeViolations } from "@/test/axe";
import { choose } from "@/test/choose";
import { errorBody } from "@/test/fixtures";
import { holdBack } from "@/test/holdBack";
import { server } from "@/test/server";
import { zipOf } from "@/test/zip";
import { AuditPackDialog, type PackSubject } from "./AuditPackDialog";
import { usePackRun } from "./packRun";
import { loadPackWords, renderAsked, servePackContents } from "./packTestKit";

const saved = vi.hoisted(() => [] as string[]);
vi.mock(
  "@/components/common/data-table/export/download",
  async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    downloadFile: (name: string) => {
      saved.push(name);
    },
  }),
);

const CONTENTS = "*/api/v1/audit-packs/contents";
const THE_ORDER: PackSubject = {
  scope: { kind: "order", value: "SO-0006" },
  name: "SO-0006",
};

beforeAll(loadPackWords);
beforeEach(() => {
  saved.length = 0;
  usePackRun.setState({ running: false });
  // The months on offer go by today.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime("2026-12-31T04:00:00Z");
});
afterEach(() => {
  vi.useRealTimers();
});

const user = userEvent.setup();
const onClose = vi.fn();
function open(subject: PackSubject | null = null) {
  onClose.mockReset();
  return renderAsked(<AuditPackDialog subject={subject} onClose={onClose} />);
}
const dialog = () => screen.getByRole("dialog");
const download = () => screen.getByRole("button", { name: "Download" });
const isOff = () => download().getAttribute("aria-disabled") === "true";
const kind = (name: string) => screen.getByRole("radio", { name });
const greyBars = () => dialog().querySelectorAll('[data-slot="skeleton"]');

describe("the dialog of one record", () => {
  it("says what it is of, asks nothing, and says what the pack would hold before anybody takes it", async () => {
    const asked = servePackContents();
    const release = holdBack(CONTENTS);
    open(THE_ORDER);
    expect(dialog()).toHaveAccessibleName("Audit pack of SO-0006");
    expect(screen.queryByRole("radiogroup")).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
    const line = within(dialog()).getByRole("status");
    // To the eye grey bars say it.
    expect(line).toHaveTextContent("Looking for the papers");
    expect(line).toHaveClass("sr-only");
    expect(greyBars()).toHaveLength(2);
    expect(isOff()).toBe(true);
    // Pressed too early it does nothing, and says that it cannot.
    await user.click(download());
    expect(onClose).not.toHaveBeenCalled();
    release();
    // An order has one order: only its papers are counted.
    expect(await screen.findByText("4 papers")).toBeVisible();
    // A screen reader says what changes in a line that was there already.
    expect(screen.getByText("4 papers")).toBe(line);
    expect(line).not.toHaveClass("sr-only");
    expect(greyBars()).toHaveLength(0);
    expect(asked).toEqual(["order SO-0006"]);
    expect(isOff()).toBe(false);
    expect(await axeViolations(dialog())).toEqual([]);
  });

  it("closes at Download, and the pack comes after that", async () => {
    servePackContents({ files: 1 });
    const { bytes } = zipOf([
      ["SO-0006/01 Customer PO.pdf", new Uint8Array(9)],
      ["Index.pdf", new Uint8Array(9)],
    ]);
    const sent: unknown[] = [];
    server.use(
      http.post("*/api/v1/audit-packs", async ({ request }) => {
        sent.push(await request.json());
        return HttpResponse.arrayBuffer(bytes.buffer, {
          headers: { "Content-Type": "application/zip" },
        });
      }),
    );
    open(THE_ORDER);
    await screen.findByText("1 paper");
    await user.click(download());
    expect(onClose).toHaveBeenCalledOnce();
    await waitFor(() => {
      expect(saved).toEqual(["audit-pack-SO-0006.zip"]);
    });
    expect(sent).toEqual([{ kind: "order", value: "SO-0006" }]);
  });

  it("asks anew each time it is opened, because a paper may have come in since", async () => {
    const asked = servePackContents();
    const { show } = open(THE_ORDER);
    await screen.findByText("4 papers");
    show(null);
    servePackContents({ files: 5 });
    show(<AuditPackDialog subject={THE_ORDER} onClose={onClose} />);
    expect(await screen.findByText("5 papers")).toBeVisible();
    expect(asked).toHaveLength(1);
  });

  it("offers nothing to download beside an error, though it was answered before", async () => {
    servePackContents();
    const { show } = open(THE_ORDER);
    await screen.findByText("4 papers");
    show(null);
    server.use(
      http.get(CONTENTS, () =>
        HttpResponse.json(errorBody("FORBIDDEN"), { status: 403 }),
      ),
    );
    show(<AuditPackDialog subject={THE_ORDER} onClose={onClose} />);
    // The last answer stands until the new one is here.
    expect(screen.getByText("4 papers")).toBeVisible();
    expect(isOff()).toBe(false);
    await screen.findByRole("button", { name: "Try again" });
    expect(screen.queryByText("4 papers")).toBeNull();
    expect(isOff()).toBe(true);
    await user.click(download());
    expect(onClose).not.toHaveBeenCalled();
  });

  it("has a button that closes it, and Escape", async () => {
    servePackContents();
    open(THE_ORDER);
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

describe("the dialog that asks whose papers", () => {
  it("asks for a month first, and for nothing before one is chosen", async () => {
    const asked = servePackContents({
      title: "December 2026",
      orders: 115,
      files: 1256,
    });
    open();
    expect(dialog()).toHaveAccessibleName("Audit pack");
    expect(
      within(screen.getByRole("radiogroup", { name: "Papers of" }))
        .getAllByRole("radio")
        .map((pill) => pill.textContent),
    ).toEqual(["Month", "Customer", "Vendor", "Order"]);
    expect(kind("Month")).toBeChecked();
    expect(isOff()).toBe(true);
    // Nothing is being looked for yet, so nothing says that it is.
    expect(screen.queryByText("Looking for the papers")).toBeNull();
    const month = screen.getByRole("combobox", { name: "Month" });
    expect(month).toHaveTextContent("Choose a month");
    expect(await axeViolations(dialog())).toEqual([]);

    await choose(user, month, "December 2026");
    expect(await screen.findByText("1,256 papers, 115 orders")).toBeVisible();
    expect(asked).toEqual(["month 2026-12"]);
    expect(isOff()).toBe(false);
  });

  it.each([
    [
      "Customer",
      "master-data/customers",
      {
        no: "C-0006",
        name: "Vellamar Network Stores",
        countryRegionCode: "IN",
      },
      "customer C-0006",
      "Name or number",
    ],
    [
      "Vendor",
      "master-data/vendors",
      { no: "V-0003", name: "Quenby Origin Works", currencyCode: "USD" },
      "vendor V-0003",
      "Name or number",
    ],
    [
      "Order",
      "orders",
      {
        orderNo: "SO-0006",
        customerNo: "C-0006",
        customerName: "Vellamar Network Stores",
        externalDocumentNo: "PO-IN-4807",
        captureState: null,
      },
      "order SO-0006",
      "Order number, PO or customer",
    ],
  ])(
    "finds a %s by its name, and takes its number",
    async (name, list, record, expected, hint) => {
      const asked = servePackContents();
      server.use(
        http.get(`*/api/v1/${list}`, () =>
          HttpResponse.json({
            data: [record],
            meta: { page: 1, pageSize: 10, total: 1 },
          }),
        ),
      );
      open();
      await user.click(kind(name));
      expect(isOff()).toBe(true);
      const field = screen.getByRole("combobox", { name });
      expect(field).toHaveAttribute("placeholder", hint);
      await user.type(field, "origin");
      await user.click(await screen.findByRole("option"));
      await screen.findByText(/4 papers/);
      expect(asked).toEqual([expected]);
      expect(isOff()).toBe(false);
    },
  );

  it("keeps the choice of each kind while another one is in view", async () => {
    const asked = servePackContents();
    open();
    await choose(
      user,
      screen.getByRole("combobox", { name: "Month" }),
      "November 2026",
    );
    await screen.findByText("4 papers, 1 order");
    await user.click(kind("Customer"));
    // No customer is chosen, and November is not theirs.
    expect(screen.queryByText("4 papers, 1 order")).toBeNull();
    expect(isOff()).toBe(true);
    await user.click(kind("Month"));
    expect(screen.getByRole("combobox", { name: "Month" })).toHaveTextContent(
      "November 2026",
    );
    expect(await screen.findByText("4 papers, 1 order")).toBeVisible();
    expect(new Set(asked)).toEqual(new Set(["month 2026-11"]));
  });
});

describe("what the pack would hold", () => {
  it("names the papers without a file behind one line, each reason with its count", async () => {
    servePackContents({
      leftOut: [
        { why: "NO_FILE", papers: 1081 },
        { why: "BANK_DETAILS", papers: 2 },
      ],
    });
    open(THE_ORDER);
    const line = await screen.findByText(
      "1,083 more are in the index without a file",
    );
    const reasons = () =>
      screen.queryAllByRole("term").map((term) => term.textContent);
    expect(line.closest("details")).not.toHaveAttribute("open");
    await user.click(line);
    expect(line.closest("details")).toHaveAttribute("open");
    expect(reasons()).toEqual([
      "No file is kept here",
      "May show a vendor's bank account: Finance can pack it",
    ]);
    expect(
      screen.getAllByRole("definition").map((count) => count.textContent),
    ).toEqual(["1,081", "2"]);
    expect(await axeViolations(dialog())).toEqual([]);
  });

  it("counts no orders when it has none, as a vendor's", async () => {
    servePackContents({ orders: 0, files: 3 });
    open({ scope: { kind: "vendor", value: "V-0003" }, name: "Quenby" });
    expect(await screen.findByText(/^3 papers/)).toHaveTextContent(
      /^3 papers$/,
    );
  });

  it.each([
    [1, 0, "The index alone", "1 paper is in the index without a file"],
    [2, 0, "The index alone", "2 papers are in the index without a file"],
    [1, 1, "1 paper", "1 more is in the index without a file"],
  ])(
    "says of %i without a file beside %i with one: %s",
    async (papers, files, headline, line) => {
      servePackContents({ files, leftOut: [{ why: "OTHER_SIGN_IN", papers }] });
      open(THE_ORDER);
      expect(await screen.findByText(headline)).toBeVisible();
      expect(screen.getByText(line)).toBeVisible();
      expect(isOff()).toBe(false);
    },
  );

  it.each([
    [
      "month",
      "2026-01",
      "January 2026",
      "No order and no paper in January 2026.",
    ],
    [
      "customer",
      "C-0050",
      "Orbel Traders (C-0050)",
      "No order and no paper of Orbel Traders (C-0050) yet.",
    ],
    [
      "vendor",
      "V-0003",
      "Quenby Origin Works (V-0003)",
      "No paper of Quenby Origin Works (V-0003) yet.",
    ],
    ["order", "SO-0006", "Order SO-0006", "No paper of Order SO-0006 yet."],
  ] as const)(
    "is nothing for a %s without papers, and there is nothing to download",
    async (of, value, title, sentence) => {
      servePackContents({ title, orders: 0, files: 0, state: "empty" });
      open({ scope: { kind: of, value }, name: title });
      const says = await screen.findByText(sentence);
      expect(says).toBeVisible();
      expect(says).not.toHaveClass("sr-only");
      // Only a vendor's papers wait for somebody who says whose they are.
      const note =
        "A paper is a vendor's once somebody has named the vendor on it.";
      expect(screen.queryByText(note) !== null).toBe(of === "vendor");
      expect(isOff()).toBe(true);
    },
  );

  // A record's page has nothing to choose, so each says where to go instead.
  it.each([
    ["month", "2026-12", "Choose one customer or one order instead."],
    [
      "customer",
      "C-0001",
      "Choose one month or one order instead, under More on Orders.",
    ],
    ["vendor", "V-0003", "Choose one month instead, under More on Orders."],
    [
      "order",
      "SO-0006",
      "Open the papers one by one on the order's Documents tab.",
    ],
  ] as const)(
    "can be more than one pack holds (%s), and says what to do then",
    async (of, value, instead) => {
      servePackContents({ files: 3200, orders: 900, state: "too_large" });
      open({ scope: { kind: of, value }, name: "Quillon" });
      expect(
        await screen.findByText(`This is more than one pack holds. ${instead}`),
      ).toBeVisible();
      expect(dialog()).not.toHaveTextContent(/3,200|once somebody has named/);
      expect(isOff()).toBe(true);
    },
  );

  it("says why it could not be read, and asks again", async () => {
    server.use(
      http.get(CONTENTS, () =>
        HttpResponse.json(errorBody("NOT_FOUND"), { status: 404 }),
      ),
    );
    open(THE_ORDER);
    const again = await screen.findByRole("button", { name: "Try again" });
    expect(isOff()).toBe(true);
    servePackContents();
    await user.click(again);
    expect(await screen.findByText("4 papers")).toBeVisible();
    expect(isOff()).toBe(false);
  });
});

it("waits while another pack is on its way, and says so", async () => {
  usePackRun.setState({ running: true });
  servePackContents();
  open(THE_ORDER);
  await screen.findByText("4 papers");
  const line = "A pack is on its way. The next one can follow when it is here.";
  expect(screen.getByText(line)).toBeVisible();
  expect(isOff()).toBe(true);
  // Whoever only hears the button hears why it is off.
  expect(download()).toHaveAccessibleDescription(line);
  await user.click(download());
  expect(onClose).not.toHaveBeenCalled();
  act(() => {
    usePackRun.setState({ running: false });
  });
  expect(screen.queryByText(line)).toBeNull();
  expect(isOff()).toBe(false);
  expect(download()).not.toHaveAttribute("aria-describedby");
});
