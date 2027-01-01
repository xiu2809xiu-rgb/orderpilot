import type { SparkMessage, SparkSource } from "@orderpilot/shared";
import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { MemoryRouter } from "react-router";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  confirmedPo,
  documentRow,
  readInvoice,
} from "@/features/documents/documentsTestKit";
import { DocumentTitle } from "@/features/documents/DocumentTitle";
import i18n from "@/i18n";
import { createQueryClient } from "@/lib/query";
import { useSessionStore } from "@/stores/session";
import { axeViolations } from "@/test/axe";
import { sessionFor } from "@/test/fixtures";
import { must } from "@/test/must";
import { server } from "@/test/server";
import {
  documentView,
  serveFile,
  servePages,
  STORED_ID,
} from "../screens/upload/uploadHarness";
import { SparkAnswerBody } from "./SparkAnswerBody";
import { foundPaper, loadSparkWords, message } from "./sparkTestKit";

beforeAll(async () => {
  await loadSparkWords();
  await i18n.loadNamespaces(["common", "directions-intake"]);
});

beforeEach(() => {
  // As a build that people use has it: the upload page is there for a demo sign-in alone.
  vi.stubEnv("DEV", false);
  useSessionStore.setState({
    status: "active",
    session: sessionFor("SUPPORT"),
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const FOUND = "Documents found";
const CLOSE = "These only come close.";

/** Draws one stored answer, as a reopened conversation shows it. */
function answerWith(answer: Partial<SparkMessage>) {
  return render(
    <QueryClientProvider client={createQueryClient()}>
      <MemoryRouter>
        <SparkAnswerBody
          answer={message({ text: "Here they are.", ...answer })}
          fresh={false}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const listing = (...sources: SparkSource[]) => answerWith({ sources });

const rowsIn = (list: string) =>
  within(screen.getByRole("list", { name: list })).getAllByRole("listitem");

const textsIn = (list: string) =>
  rowsIn(list).map((row) => row.textContent.replace(/\s+/g, " ").trim());

describe("the papers under an answer", () => {
  it("are said with their number, what they are, for which PO, and from whom", () => {
    listing(
      foundPaper("a"),
      foundPaper("b", { type: "CUSTOMER_PO", documentNo: null }),
      foundPaper("c", { poNo: null, company: null, readByAi: true }),
      foundPaper("d", {
        name: "scan_0032.pdf",
        type: null,
        documentNo: null,
        poNo: null,
        company: null,
      }),
    );
    expect(textsIn(FOUND)).toEqual([
      "PK-5512 Packing list for PO 4500123, Quillon Trading Pte Ltd",
      "PO 4500123 Customer PO, Quillon Trading Pte Ltd",
      "PK-5512 Packing list Read by AI",
      "scan_0032.pdf",
    ]);
    expect(screen.queryByText(CLOSE)).toBeNull();
    expect(screen.queryByText("Sources Spark looked at")).toBeNull();
  });

  it("each open their own review page, and say the name of their file", () => {
    listing(foundPaper("a/b?c"), foundPaper("d"));
    const links = rowsIn(FOUND).map((row) => within(row).getByRole("link"));
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "/upload?document=a%2Fb%3Fc",
      "/upload?document=d",
    ]);
    expect(links.map((link) => link.getAttribute("title"))).toEqual([
      "synthetic packing list a/b?c.pdf",
      "synthetic packing list d.pdf",
    ]);
    expect(links[1]).toHaveAccessibleName(
      "PK-5512 Packing list for PO 4500123, Quillon Trading Pte Ltd",
    );
  });

  // The two are drawn apart. One set of words keeps them from saying two things of one paper.
  it.each([
    ["a confirmed PO", confirmedPo(1), ""],
    ["an invoice that the AI read", readInvoice(1), ""],
    ["a file that nobody has read", documentRow(1), ""],
    [
      "a paper found by its parts",
      readInvoice(1, { foundParts: ["HX-MK-750B", "HX-MK-751B"] }),
      "hx mk",
    ],
    ["a paper found by the name of its file", readInvoice(1), "0001"],
    ["a paper found by its company", readInvoice(1), "barrow"],
  ])("say of %s what the Documents page says", (_case, row, search) => {
    const page = render(
      <MemoryRouter>
        <DocumentTitle row={row} href="/x" search={search} />
      </MemoryRouter>,
    );
    const said = [...page.container.querySelectorAll("a, span")].map(
      ({ textContent }) => textContent,
    );
    page.unmount();
    expect(said.length).toBeGreaterThan(0);
    const { name, type, documentNo, poNo, company, foundParts } = row;
    listing(
      foundPaper("a", {
        ...{ name, type, documentNo, poNo, company, foundParts },
        ...(search === "" ? {} : { search }),
      }),
    );
    const drawn = [...must(rowsIn(FOUND)[0]).querySelectorAll("span > span")]
      .map(({ textContent }) => textContent)
      .map((text) => text.replace(`, ${company ?? ""}`, ""));
    expect(drawn).toEqual(said);
  });

  it("say the customer's or the order's number when the search found them by it", () => {
    const [customerNo, orderNo] = ["C-0036", "SO-20261202-0001"];
    listing(
      foundPaper("a", { search: customerNo, customerNo }),
      foundPaper("b", { search: orderNo, orderNo }),
      foundPaper("c", {
        search: "C-0036 mk750",
        customerNo,
        foundParts: ["HX-MK-750B"],
      }),
    );
    const row = "PK-5512 Packing list for PO 4500123, Quillon Trading Pte Ltd";
    expect(textsIn(FOUND)).toEqual([
      `${row} Customer C-0036`,
      `${row} Order SO-20261202-0001`,
      `${row} Part HX-MK-750B, Customer C-0036`,
    ]);
  });

  it("stand between the answer and the button to all of them, and the rest comes last", () => {
    const { container } = answerWith({
      text: "I found these documents for Quillon.",
      sources: [
        { kind: "order", id: "SO-0006", label: "Order SO-0006" },
        foundPaper("a"),
      ],
      opens: [
        {
          place: "documents",
          find: { filters: { search: "Quillon" }, matched: 12 },
        },
      ],
    });
    const text = container.textContent;
    const at = [
      "I found these documents for Quillon.",
      "PK-5512",
      "Open all 12 in Documents",
      "Order SO-0006",
    ].map((words) => text.indexOf(words));
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(at).not.toContain(-1);
  });

  it("are drawn as text and never as markup", () => {
    const name = "<img src=x onerror=alert(1)>.pdf";
    listing(
      foundPaper("a", { name, documentNo: null, company: "<b>Quillon</b>" }),
    );
    expect(document.querySelector("img, b")).toBeNull();
    expect(textsIn(FOUND)).toEqual([
      `${name} Packing list for PO 4500123, <b>Quillon</b>`,
    ]);
  });

  it("ask the server for nothing until somebody presses", () => {
    const asked = vi.fn();
    server.events.on("request:start", asked);
    listing(foundPaper("a"), foundPaper("b", { close: true }));
    expect(rowsIn(FOUND)).toHaveLength(1);
    expect(asked).not.toHaveBeenCalled();
    server.events.removeAllListeners();
  });

  it("pass axe, with what comes close and a page that was read", async () => {
    const { container } = listing(
      { kind: "document", id: "a", label: "Document a.pdf, page 1", page: 1 },
      foundPaper("a", { readByAi: true }),
      foundPaper("b", { close: true, foundParts: ["HX-MK-750B"] }),
      foundPaper("c", { close: true, documentNo: null }),
    );
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe("a paper that only comes close", () => {
  const near = (id: string) =>
    foundPaper(id, {
      close: true,
      search: "HX-MK-705B",
      foundParts: ["HX-MK-750B"],
    });

  it("is said to, whatever the answer claims", () => {
    answerWith({
      text: "Here is the packing list with exactly HX-MK-705B.",
      sources: [near("a"), near("b")],
    });
    expect(screen.queryByRole("list", { name: FOUND })).toBeNull();
    expect(textsIn(CLOSE)).toEqual([
      "PK-5512 Packing list for PO 4500123, Quillon Trading Pte Ltd Part HX-MK-750B",
      "PK-5512 Packing list for PO 4500123, Quillon Trading Pte Ltd Part HX-MK-750B",
    ]);
    expect(screen.getByText(CLOSE)).toBeVisible();
  });

  it("is said to be one when it is alone", () => {
    listing(near("a"));
    expect(rowsIn("This one only comes close.")).toHaveLength(1);
  });
});

describe("the papers of several searches", () => {
  const LISTS = { type: "PACKING_LIST" } as const;
  const NARROW = { ...LISTS, search: "PO 4500124" };
  const both = [
    foundPaper("a", { close: true, searchedBy: NARROW }),
    foundPaper("a", { searchedBy: LISTS }),
    foundPaper("b", { documentNo: "PK-5513", searchedBy: LISTS }),
  ];

  it("stand in a list for each, under what it was searched by, whatever the answer claims", () => {
    answerWith({
      text: "I found the packing lists for PO 4500124: these three.",
      sources: both,
    });
    expect(screen.queryByRole("list", { name: FOUND })).toBeNull();
    expect(screen.getAllByRole("list")).toHaveLength(2);
    const narrow = screen.getByText("Packing list, PO 4500124");
    const wide = screen.getByText("Packing list");
    expect(narrow).toBeVisible();
    expect(wide).toBeVisible();
    expect(
      narrow.compareDocumentPosition(wide) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    const row = "Packing list for PO 4500123, Quillon Trading Pte Ltd";
    expect(
      textsIn("Packing list, PO 4500124 This one only comes close."),
    ).toEqual([`PK-5512 ${row}`]);
    expect(textsIn("Packing list")).toEqual([
      `PK-5512 ${row}`,
      `PK-5513 ${row}`,
    ]);
  });

  it("say what the one list was searched by, when the other search found nothing", () => {
    listing(foundPaper("a", { searchedBy: {} }));
    expect(rowsIn("Newest uploads")).toHaveLength(1);
    expect(screen.getByText("Newest uploads")).toBeVisible();
  });

  it("show a page that was read once, where its paper is named first", () => {
    listing(
      { kind: "document", id: "a", label: "Document a.pdf, page 1", page: 1 },
      ...both,
    );
    const shown = screen.getAllByRole("button", { name: "Show page 1" });
    expect(shown).toHaveLength(1);
    expect(
      screen.getByRole("list", {
        name: "Packing list, PO 4500124 This one only comes close.",
      }),
    ).toContainElement(must(shown[0]));
  });

  it("pass axe", async () => {
    const { container } = listing(...both);
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe("a paper that Spark found and read", () => {
  const READ: SparkSource = {
    kind: "document",
    id: STORED_ID,
    label: "Document po.pdf, page 2",
    page: 2,
  };

  it("has its page in its row, and no chip of its own", async () => {
    server.use(
      http.get("*/api/v1/documents/:id", () =>
        HttpResponse.json({ data: documentView({ name: "po.pdf" }) }),
      ),
    );
    serveFile();
    servePages([{ segments: [] }, { segments: [] }]);
    listing(READ, foundPaper(STORED_ID));
    expect(rowsIn(FOUND)).toHaveLength(1);
    expect(screen.queryByText("Sources Spark looked at")).toBeNull();
    expect(screen.queryByText(READ.label)).toBeNull();
    const row = within(must(rowsIn(FOUND)[0]));
    expect(row.getByRole("link")).toHaveAttribute(
      "href",
      `/upload?document=${STORED_ID}&page=2`,
    );
    const button = row.getByRole("button", { name: "Show page 2" });
    expect(button).toHaveAttribute("aria-expanded", "false");
    await userEvent.setup().click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
    const full = await row.findByRole("link", { name: "Open full page" });
    expect(full).toHaveAttribute(
      "href",
      `/upload?document=${STORED_ID}&page=2`,
    );
  });

  it("keeps the chip it always had when nothing lists it", () => {
    listing(READ);
    expect(screen.queryByRole("list", { name: FOUND })).toBeNull();
    expect(screen.getByRole("link", { name: READ.label })).toBeVisible();
    expect(screen.getByRole("button", { name: "Show page 2" })).toBeVisible();
  });
});

describe("where the session has no upload page", () => {
  it.each([
    ["a sign-in of its own", { ...sessionFor("SUPPORT"), demo: false }],
    ["a role that may not upload", sessionFor("WAREHOUSE")],
  ])("the papers are plain text for %s", (_case, session) => {
    useSessionStore.setState({ status: "active", session });
    listing(foundPaper("a"));
    expect(textsIn(FOUND)).toEqual([
      "PK-5512 Packing list for PO 4500123, Quillon Trading Pte Ltd",
    ]);
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByTitle("synthetic packing list a.pdf")).toBeVisible();
  });
});
