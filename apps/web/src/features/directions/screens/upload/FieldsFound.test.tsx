import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import i18n from "@/i18n";
import type { DocumentsRead200Data } from "@/lib/api/generated/model";
import { createQueryClient } from "@/lib/query";
import { axeViolations } from "@/test/axe";
import { fakePdf } from "@/test/fakePdfjs";
import { FakeResizeObserver } from "@/test/fakeResizeObserver";
import { holdBack } from "@/test/holdBack";
import { must } from "@/test/must";
import { FieldsFound } from "./FieldsFound";
import {
  fieldsView,
  foundField,
  SAMPLE_FIELDS,
  serveFields,
} from "./fieldsHarness";
import { signIn } from "./reviewMount";
import { classification } from "./typeHarness";
import { servePages, documentView } from "./uploadHarness";

beforeAll(async () => {
  await i18n.loadNamespaces(["directions", "directions-intake", "common"]);
});

const scrolled = vi.fn();
const scrolledTo = () => scrolled.mock.contexts as HTMLElement[];
beforeEach(() => {
  FakeResizeObserver.width = 480;
  scrolled.mockClear();
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
    configurable: true,
    value: scrolled,
  });
});
afterEach(() => {
  signIn(null);
  Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
});

/** Two pages, with a piece of text on each and one on page 2 that may be hidden. */
const TWO_PAGES = [
  { segments: [{ box: [0.1, 0.1, 0.3, 0.03] as const }] },
  {
    segments: [
      { box: [0.1, 0.3, 0.3, 0.03] as const },
      {
        box: [0.5, 0.5, 0.2, 0.02] as const,
        flags: [{ flag: "hidden" as const, reason: "white_text" }],
      },
    ],
  },
] as const;

function mount(
  options: { demo?: boolean; onDemo?: () => void; name?: string } = {},
) {
  const document = documentView({
    status: "NEEDS_REVIEW",
    name: options.name ?? "po.pdf",
    counts: { pages: 2, segments: 3, characters: 100, hidden: 1 },
  }) as unknown as DocumentsRead200Data;
  return render(
    <QueryClientProvider client={createQueryClient()}>
      <FieldsFound
        document={document}
        demo={options.demo ?? false}
        onDemo={options.onDemo ?? (() => undefined)}
      />
    </QueryClientProvider>,
  );
}

const list = () => screen.findByRole("group", { name: "Fields found" });
const row = async (name: RegExp) =>
  within(await list()).getByRole("button", { name });
const boxes = () => screen.findByRole("group", { name: "Fields on this page" });
const box = async (name: string) =>
  within(await boxes()).findByRole("button", { name });
const drawnPage = (page: number) =>
  waitFor(() => {
    expect(
      document.querySelector('[data-slot="page-sheet"][data-drawn="true"]'),
    ).not.toBeNull();
    expect(screen.getByText(`Page ${String(page)} of 2`)).toBeVisible();
  });

describe("the fields found on a document that needs review", () => {
  it("says over the page how many fields were found and how many are to check, and to somebody who may decide that nothing is confirmed", async () => {
    signIn("SUPPORT");
    serveFields();
    servePages(TWO_PAGES);
    mount();
    // Six of the seven have a value; the four that are uncertain are to check.
    expect(
      await screen.findByText("Found 6 fields. 4 to check first."),
    ).toBeVisible();
    expect(
      screen.getByText("Nothing is confirmed yet, and no order is made."),
    ).toBeVisible();
  });

  it("keeps how it was read one press away: how much text there was, who read it, and that confidence is no measured accuracy", async () => {
    const user = userEvent.setup();
    serveFields();
    servePages(TWO_PAGES);
    mount();
    await screen.findByText(/^Found 6 fields/);
    const how = [
      "Read 2 pages and 3 pieces of text",
      "Read by: Mock AI, by fixed rules",
      "Confidence is what the reader reported, lowered by what the page shows. It is not a measured accuracy.",
    ];
    for (const words of how) {
      expect(screen.getByText(words)).not.toBeVisible();
    }
    await user.click(
      screen.getByText("How this was read", { selector: "summary" }),
    );
    for (const words of how) expect(screen.getByText(words)).toBeVisible();
  });

  it("names the model when a model read the fields, and says what the reader noted in words", async () => {
    serveFields({
      view: fieldsView({
        mock: false,
        model: "a-synthetic-model",
        warnings: ["more_than_one_currency", "lines_do_not_add_up"],
      }),
    });
    servePages(TWO_PAGES);
    mount();
    expect(
      await screen.findByText("Read by: a-synthetic-model"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Mock AI/)).toBeNull();
    const notes = must(
      screen
        .getByText("What the reader noted")
        .closest<HTMLElement>('[data-slot="alert"]'),
    );
    expect(
      within(notes).getByText("More than one currency is printed on it."),
    ).toBeVisible();
    expect(
      within(notes).getByText("The lines do not add up to the total."),
    ).toBeVisible();
  });

  it("lists the fields to check first and the fields found after them, in two parts", async () => {
    serveFields();
    servePages(TWO_PAGES);
    mount();
    const fields = await list();
    const parts = within(fields).getAllByRole("heading", { level: 3 });
    expect(parts.map((part) => part.textContent)).toEqual([
      "To check (4)",
      "The rest (4)",
      // The item lines close the card, with Not a line for each (step 6b).
      "Item lines (1)",
    ]);
    const toCheck = within(
      within(fields).getByRole("region", { name: "To check (4)" }),
    );
    expect(toCheck.getAllByRole("button")).toHaveLength(4);
    expect(
      toCheck.getByRole("button", { name: /^Payment terms/ }),
    ).toBeVisible();
    const found = within(
      within(fields).getByRole("region", { name: "The rest (4)" }),
    );
    expect(found.getByRole("button", { name: /^Customer name/ })).toBeVisible();
    expect(found.queryByRole("button", { name: /^Payment terms/ })).toBeNull();
  });

  it("has one part when there is none to check", async () => {
    serveFields({ view: fieldsView({ fields: [foundField()] }) });
    mount();
    expect(
      within(await list())
        .getAllByRole("heading", { level: 3 })
        .map((one) => one.textContent),
    ).toEqual(["The rest (1)"]);
  });

  it("gives each field its confidence as a number and a word, and requires approval, with the reasons, only for a field to check", async () => {
    serveFields();
    servePages(TWO_PAGES);
    mount();
    const terms = await row(/^Payment terms/);
    expect(terms).toHaveTextContent("Net 30 days");
    expect(terms).toHaveTextContent("60 percent confidence, Unsure");
    const toCheck = terms.closest("li");
    expect(toCheck).not.toBeNull();
    expect(
      within(toCheck as HTMLElement).getByText("Requires approval"),
    ).toBeVisible();
    expect(
      within(toCheck as HTMLElement).getByText(
        "The reader was unsure: it chose between values, or the value was hard to read.",
      ),
    ).toBeVisible();
    const sure = (await row(/^Customer name/)).closest("li") as HTMLElement;
    expect(sure).toHaveTextContent("95 percent confidence, Confident");
    expect(within(sure).queryByText("Requires approval")).toBeNull();
    // A note that it was found where the reader pointed is not a reason to check.
    expect(
      screen.queryByText("It was found where the reader pointed."),
    ).toBeNull();
  });

  it("says which line and page a field is on", async () => {
    serveFields();
    servePages(TWO_PAGES);
    mount();
    expect(await row(/^Part number \(Line 1, Page 1\)/)).toHaveTextContent(
      "AB-100",
    );
    expect(await row(/^Payment terms \(Page 2\)/)).toBeVisible();
  });

  it("says a field is not on the page, with what the reader said, and that a required field is missing", async () => {
    serveFields();
    servePages(TWO_PAGES);
    mount();
    const absent = (await row(/^Incoterms/)).closest("li") as HTMLElement;
    expect(within(absent).getByText("Not found on the page")).toBeVisible();
    expect(
      within(absent).getByText("The reader said: FOB Singapore"),
    ).toBeVisible();
    expect(within(absent).queryByText(/A required field/)).toBeNull();
    const missing = (await row(/^Unit price/)).closest("li") as HTMLElement;
    // Said once, by the reason the server gave, and not again above it.
    expect(within(missing).getAllByText(/A required field/)).toHaveLength(1);
    expect(
      within(missing).getByText("A required field, and it was not found."),
    ).toBeVisible();
  });
});

describe("the boxes on the page and the list, chosen both ways", () => {
  it("draws a box for each field on this page, named by its field and its value, out of the tab order", async () => {
    serveFields();
    servePages(TWO_PAGES);
    mount();
    await drawnPage(1);
    const group = await boxes();
    const names = within(group)
      .getAllByRole("button")
      .map((button) => button.getAttribute("aria-label"));
    expect(names).toEqual([
      "Customer name: Sample Buyer Pte Ltd",
      "PO number: PO-DEMO-1001",
      "Currency: USD",
      "Part number: AB-100",
    ]);
    for (const button of within(group).getAllByRole("button")) {
      expect(button).toHaveAttribute("tabindex", "-1");
    }
    // A box of an uncertain field says so by its dashed outline, not by colour alone.
    expect(await box("Currency: USD")).toHaveAttribute(
      "data-uncertain",
      "true",
    );
  });

  it("lights the box when a row is chosen, and brings the box into view", async () => {
    const user = userEvent.setup();
    serveFields();
    servePages(TWO_PAGES);
    mount();
    await drawnPage(1);
    const pick = await row(/^Customer name/);
    expect(pick).toHaveAttribute("aria-pressed", "false");
    await user.click(pick);
    expect(pick).toHaveAttribute("aria-pressed", "true");
    const lit = await box("Customer name: Sample Buyer Pte Ltd");
    expect(lit).toHaveAttribute("data-selected", "true");
    expect(await box("PO number: PO-DEMO-1001")).toHaveAttribute(
      "data-selected",
      "false",
    );
    await waitFor(() => {
      expect(scrolledTo()).toContain(lit);
    });
  });

  it("lights the row when a box is chosen, and brings the row into view", async () => {
    const user = userEvent.setup();
    serveFields();
    servePages(TWO_PAGES);
    mount();
    await drawnPage(1);
    await user.click(await box("PO number: PO-DEMO-1001"));
    const pick = await row(/^PO number/);
    expect(pick).toHaveAttribute("aria-pressed", "true");
    expect(pick.closest("li")).toHaveAttribute("data-selected", "true");
    await waitFor(() => {
      expect(scrolledTo()).toContain(pick.closest("li"));
    });
    // The page does not move for a box on it, and no box is brought into view by its own press.
    expect(scrolledTo()).not.toContain(await box("PO number: PO-DEMO-1001"));
  });

  it("has one thing chosen at a time: a field, or a line that somebody asked to see after it", async () => {
    const user = userEvent.setup();
    serveFields({
      view: fieldsView({
        classification: classification({ type: "CUSTOMER_PO", page: 1 }),
      }),
    });
    servePages(TWO_PAGES);
    mount();
    await drawnPage(1);
    /** What stands out on the page: that is what the zoom keeps in view. */
    const chosen = () => [
      ...document.querySelectorAll(
        '[data-slot="page-frame"] [data-selected="true"]',
      ),
    ];
    const pick = await row(/^Customer name/);
    await user.click(pick);
    const lit = await box("Customer name: Sample Buyer Pte Ltd");
    expect(chosen()).toEqual([lit]);

    await user.click(screen.getByRole("button", { name: "Show on page" }));
    const line = screen.getByRole("img", {
      name: "The line you chose, on the page",
    });
    expect(chosen()).toEqual([line]);
    expect(pick).toHaveAttribute("aria-pressed", "false");

    await user.click(pick);
    expect(chosen()).toEqual([lit]);
    expect(line).not.toBeInTheDocument();
  });

  it("turns the page to a chosen field's page, and its box is there", async () => {
    const user = userEvent.setup();
    serveFields();
    servePages(TWO_PAGES);
    mount();
    await drawnPage(1);
    expect(
      within(await boxes()).queryByRole("button", { name: /^Total/ }),
    ).toBeNull();
    await user.click(await row(/^Total/));
    await drawnPage(2);
    const lit = await box("Total: 5,000.00");
    expect(lit).toHaveAttribute("data-selected", "true");
    expect(
      within(await boxes()).queryByRole("button", { name: /^Customer name/ }),
    ).toBeNull();
    // It was brought into view after the page was drawn, once.
    await waitFor(() => {
      expect(scrolledTo()).toContain(lit);
    });
    const times = scrolledTo().filter((one) => one === lit).length;
    await user.click(screen.getByRole("button", { name: "Previous page" }));
    await drawnPage(1);
    await user.click(screen.getByRole("button", { name: "Next page" }));
    await drawnPage(2);
    expect(scrolledTo().filter((one) => one.id === lit.id)).toHaveLength(times);
  });

  it("pads the boxes on a page of a PDF that the AI read from its picture, and only there", async () => {
    const user = userEvent.setup();
    serveFields();
    servePages([TWO_PAGES[0], { ...TWO_PAGES[1], readBy: "MODEL" }]);
    mount();
    await drawnPage(1);
    expect(await box("PO number: PO-DEMO-1001")).toHaveAttribute(
      "data-approximate",
      "false",
    );
    await user.click(screen.getByRole("button", { name: "Next page" }));
    await drawnPage(2);
    expect(await box("Total: 5,000.00")).toHaveAttribute(
      "data-approximate",
      "true",
    );
  });

  it("says so on a field that has a value but no box, and lights nothing on the page for it", async () => {
    const user = userEvent.setup();
    serveFields({
      view: fieldsView({
        fields: SAMPLE_FIELDS.map((field) =>
          field.id === "paymentTerms" ? { ...field, box: null } : field,
        ),
      }),
    });
    servePages(TWO_PAGES);
    mount();
    const pick = await row(/^Payment terms/);
    const item = pick.closest("li") as HTMLElement;
    expect(within(item).getByText("Not located on the page")).toBeVisible();
    expect(within(item).queryByText("Not found on the page")).toBeNull();
    // A field that is on the page says nothing of the kind.
    const placed = (await row(/^Customer name/)).closest("li") as HTMLElement;
    expect(within(placed).queryByText("Not located on the page")).toBeNull();
    await user.click(pick);
    expect(pick).toHaveAttribute("aria-pressed", "true");
    // Payment terms is on page 2, so look there: no box is lit for it.
    await user.click(screen.getByRole("button", { name: "Next page" }));
    await drawnPage(2);
    const lit = within(await boxes())
      .queryAllByRole("button")
      .filter((button) => button.getAttribute("data-selected") === "true");
    expect(lit).toEqual([]);
  });

  it("lights only the row for a field that is not on the page, and leaves the page where it is", async () => {
    const user = userEvent.setup();
    serveFields();
    servePages(TWO_PAGES);
    mount();
    await drawnPage(1);
    const pick = await row(/^Incoterms/);
    await user.click(pick);
    expect(pick).toHaveAttribute("aria-pressed", "true");
    // Not by the faint tint alone: a mark that shows with no box on the page.
    expect(pick.closest("li")?.className).toContain("var(--ring)");
    expect(screen.getByText("Page 1 of 2")).toBeVisible();
    const lit = within(await boxes())
      .getAllByRole("button")
      .filter((button) => button.getAttribute("data-selected") === "true");
    expect(lit).toEqual([]);
  });

  it("draws no outline over plain text under the boxes, and keeps the outline of text that may be hidden", async () => {
    const user = userEvent.setup();
    serveFields();
    servePages(TWO_PAGES);
    mount();
    await drawnPage(1);
    expect(document.querySelectorAll(".dx-pdf-outline")).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "Next page" }));
    await drawnPage(2);
    const outlines = document.querySelectorAll(".dx-pdf-outline");
    expect(outlines).toHaveLength(1);
    expect(outlines[0]).toHaveAttribute("data-hidden", "true");
    // The legend does not describe outlines that are not drawn.
    expect(screen.queryByText("Text the server's checks found")).toBeNull();
    expect(
      screen.getByText(/Text that may not be visible: it is drawn in white/),
    ).toBeVisible();
  });
});

describe("the other states of the fields", () => {
  it("says it is loading, with the page already on its way", async () => {
    serveFields();
    servePages(TWO_PAGES);
    const come = holdBack("*/api/v1/documents/:id/fields");
    mount();
    expect(
      await screen.findByRole("status", { name: "Loading the fields" }),
    ).toBeVisible();
    await drawnPage(1);
    come();
    expect(await list()).toBeVisible();
    expect(
      screen.queryByRole("status", { name: "Loading the fields" }),
    ).toBeNull();
  });

  it("copies the trace id of a failed fields read with its Copy button", async () => {
    const user = userEvent.setup();
    // user-event installs its own clipboard; spy on it after setup.
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue(undefined);
    serveFields({ status: 503, traceId: "trace-fields-copy" });
    servePages(TWO_PAGES);
    mount();
    expect(await screen.findByText("trace-fields-copy")).toBeVisible();
    await user.click(screen.getByRole("button", { name: /copy trace id/i }));
    expect(writeText).toHaveBeenCalledWith("trace-fields-copy");
  });

  it("shows the error with its trace id and Try again, and keeps the page drawn", async () => {
    const user = userEvent.setup();
    serveFields({ status: 503, traceId: "trace-fields-7" });
    servePages(TWO_PAGES);
    mount();
    expect(await screen.findByText("Could not load the fields")).toBeVisible();
    expect(screen.getByText("trace-fields-7")).toBeVisible();
    await drawnPage(1);
    // With no fields there are no boxes, so the plain outlines stay.
    expect(document.querySelectorAll(".dx-pdf-outline")).toHaveLength(1);
    serveFields();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await list()).toBeVisible();
    expect(screen.queryByText("Could not load the fields")).toBeNull();
  });

  it("puts focus on the fields column when Try again brings the list, not on the page body", async () => {
    const user = userEvent.setup();
    serveFields({ status: 503, traceId: "trace-fields-8" });
    servePages(TWO_PAGES);
    mount();
    const retry = await screen.findByRole("button", { name: "Try again" });
    serveFields();
    retry.focus();
    await user.keyboard("{Enter}");
    const group = await list();
    await waitFor(() => {
      expect(document.activeElement).toBe(group.parentElement);
    });
    expect(document.activeElement).not.toBe(document.body);
  });

  it("tells a role that may not see prices, and does not offer Try again", async () => {
    serveFields({ status: 403, code: "FORBIDDEN" });
    servePages(TWO_PAGES);
    mount();
    expect(
      await screen.findByText("You cannot see these fields"),
    ).toBeVisible();
    expect(
      screen.getByText(
        "Your role cannot see these fields because they carry prices.",
      ),
    ).toBeVisible();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("says no field was found when there are none, and still draws the page with its outlines", async () => {
    serveFields({ view: fieldsView({ fields: [] }) });
    servePages(TWO_PAGES);
    mount();
    expect(await screen.findByText("No fields were found")).toBeVisible();
    await drawnPage(1);
    expect(document.querySelectorAll(".dx-pdf-outline")).toHaveLength(1);
    expect(screen.getByText(/None to check first\./)).toBeVisible();
  });

  it("shows on the page what the type was read from, though no field was found", async () => {
    const user = userEvent.setup();
    serveFields({
      view: fieldsView({ fields: [], classification: classification() }),
    });
    servePages(TWO_PAGES);
    mount();
    await screen.findByText("No fields were found");
    await drawnPage(1);
    await user.click(screen.getByRole("button", { name: "Show on page" }));
    expect(
      screen.getByRole("img", { name: "The line you chose, on the page" }),
    ).toBeVisible();
    // The outlines of the text stay, as there are no boxes of fields.
    expect(document.querySelectorAll(".dx-pdf-outline")).toHaveLength(1);
    expect(
      screen.queryByRole("group", { name: "Fields on this page" }),
    ).toBeNull();
  });

  it("is partial while the page is still being drawn: the list does not wait for the drawing", async () => {
    fakePdf.holdRenders = true;
    serveFields({ view: fieldsView({ fields: [foundField()] }) });
    servePages(TWO_PAGES);
    mount();
    expect(await row(/^PO number/)).toBeVisible();
    expect(screen.getByText("Drawing page 1")).toBeVisible();
    expect(
      screen.queryByRole("group", { name: "Fields on this page" }),
    ).toBeNull();
  });
});

describe("the demo review of the two sample files", () => {
  it("keeps Open the demo review under everything for a sample, and says it is a scripted demo", async () => {
    const user = userEvent.setup();
    const onDemo = vi.fn();
    serveFields();
    servePages(TWO_PAGES);
    mount({ demo: true, name: "po-boxed-so-0102.pdf", onDemo });
    await user.click(
      await screen.findByRole("button", { name: "Open the demo review" }),
    );
    expect(onDemo).toHaveBeenCalledTimes(1);
    expect(
      screen.getByText(
        "The two sample files also have a scripted demo review. It is not read from your file.",
      ),
    ).toBeVisible();
  });

  it("offers no demo review for any other file", async () => {
    serveFields();
    servePages(TWO_PAGES);
    mount();
    await list();
    expect(
      screen.queryByRole("button", { name: "Open the demo review" }),
    ).toBeNull();
  });
});

describe("accessibility of the fields", () => {
  it("has no violations with the list, the boxes and a chosen field, nor while loading, nor when the fields failed", async () => {
    const user = userEvent.setup();
    serveFields();
    servePages(TWO_PAGES);
    const view = mount();
    await drawnPage(1);
    await user.click(await row(/^Currency/));
    expect(await axeViolations(view.container)).toEqual([]);
    view.unmount();

    serveFields({ status: 500 });
    const failed = mount();
    await screen.findByText("Could not load the fields");
    expect(await axeViolations(failed.container)).toEqual([]);
    failed.unmount();

    serveFields({ view: fieldsView({ fields: SAMPLE_FIELDS.slice(0, 2) }) });
    const loading = mount();
    expect(await axeViolations(loading.container)).toEqual([]);
  }, 30_000);
});
