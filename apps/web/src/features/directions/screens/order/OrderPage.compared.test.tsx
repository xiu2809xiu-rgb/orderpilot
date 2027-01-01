import type { CheckResult, DocumentType } from "@orderpilot/shared";
import { screen, within } from "@testing-library/react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { useSessionStore } from "@/stores/session";
import { axeViolations } from "@/test/axe";
import { sessionFor } from "@/test/fixtures";
import { loadNamespaces, SPECS, stubApi } from "../orders/ordersTestKit";
import { OrderPage } from "./OrderPage";
import {
  flowOf,
  renderWithToasts,
  stubFlow,
  stubTimeline,
} from "./orderPageTestKit";

const [ORDER] = SPECS.map((spec) => spec.orderNo);
if (!ORDER) throw new Error("no spec");

type Side = DocumentType | "BUSINESS_CENTRAL";

const NAMES: Partial<Record<Side, string>> = {
  CUSTOMER_PO: "Customer PO",
  PROFORMA_INVOICE: "Proforma Invoice",
  PACKING_LIST: "Packing List",
  SALES_INVOICE: "Sales Invoice",
  BILL_OF_LADING: "Bill of Lading",
  BUSINESS_CENTRAL: "Business Central",
};

/**
 * A result as the tracker sends it for a sample order. It cites the documents
 * it read: both when it compared them, only the first while the second has not
 * come, and the PO for a check against Business Central.
 */
function result(
  [from, to]: [Side, Side],
  outcome: CheckResult["outcome"],
  chipKind?: CheckResult["chipKind"],
): CheckResult {
  const side = (type: Side) => ({
    type,
    label: NAMES[type] ?? type,
    shortLabel: NAMES[type] ?? type,
    number: null,
  });
  const read: DocumentType[] =
    from === "BUSINESS_CENTRAL" || to === "BUSINESS_CENTRAL"
      ? ["CUSTOMER_PO"]
      : outcome === "pending" || outcome === "overdue"
        ? [from]
        : [from, to];
  return {
    id: `${from}-${to}`,
    ruleId: "mock.doc",
    ruleLabel: `${NAMES[from] ?? from} against ${NAMES[to] ?? to} (sample result)`,
    orderNo: ORDER ?? "",
    outcome,
    chipKind,
    pair: { from: side(from), to: side(to) },
    expected: "1",
    actual: "1",
    tolerance: { label: "Exact", value: "0" },
    evidence: read.map((documentType) => ({
      documentId: `doc-${documentType}`,
      documentType,
      location: "header: total",
      value: "1",
    })),
    checkedAt: "2026-12-10T09:00:00.000Z",
  };
}

/** The papers of a shipped order whose bill of lading is late and whose invoice has not come, as SO-0024 is. */
const WAITING = [
  result(["BUSINESS_CENTRAL", "BUSINESS_CENTRAL"], "fail", "warning"),
  result(["CUSTOMER_PO", "PROFORMA_INVOICE"], "pass", "success"),
  result(["CUSTOMER_PO", "PACKING_LIST"], "pass", "success"),
  result(["PROFORMA_INVOICE", "SALES_INVOICE"], "pending", "warning"),
  result(["PACKING_LIST", "BILL_OF_LADING"], "overdue", "destructive"),
];

/** An order with every paper in. */
const COMPLETE = [
  result(["BUSINESS_CENTRAL", "BUSINESS_CENTRAL"], "pass"),
  result(["CUSTOMER_PO", "PROFORMA_INVOICE"], "pass"),
  result(["CUSTOMER_PO", "PACKING_LIST"], "fail", "warning"),
  result(["PROFORMA_INVOICE", "SALES_INVOICE"], "pass"),
  result(["PACKING_LIST", "BILL_OF_LADING"], "pass"),
];

const paper = (
  type: DocumentType,
  status: "confirmed" | "to-confirm" | "expected" = "confirmed",
) => ({
  id: `flow-${type}`,
  type,
  number: status === "expected" ? null : `NO-${type}`,
  status,
  receivedAt: status === "expected" ? null : "2026-12-02T01:00:00.000Z",
  dueDate: status === "expected" ? "2026-12-08" : null,
});

/** The Documents tab of the order with these results, once its rows are drawn. */
async function documentsWith(
  checks: readonly CheckResult[],
  options: { documents?: unknown[]; toConfirm?: boolean } = {},
) {
  stubApi({ toConfirm: options.toConfirm ? [ORDER ?? ""] : [] });
  // The kit types a check's document as a plain string; the page reads the shared type.
  stubTimeline((timeline) => ({ ...timeline, checks: [...checks] }));
  stubFlow(() => flowOf(ORDER ?? "", { documents: options.documents ?? [] }));
  const view = renderWithToasts(
    <OrderPage orderNo={ORDER ?? ""} />,
    `/orders/${ORDER ?? ""}?tab=documents`,
  );
  const panel = await screen.findByRole("tabpanel", { name: /^Documents/ });
  await within(panel).findByText("Customer PO");
  const row = (label: string) => {
    const item = within(panel).getByText(label).closest("li");
    if (!item) throw new Error(`no row for ${label}`);
    return within(item);
  };
  return { view, panel: within(panel), row };
}

const checksTab = () => screen.getByRole("tab", { name: /^Checks/ });
const countOf = (tab: HTMLElement) =>
  tab.querySelector<HTMLElement>(".od-view-count");

beforeAll(loadNamespaces);
beforeEach(() => {
  useSessionStore.setState({
    status: "active",
    session: sessionFor("SUPPORT"),
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  useSessionStore.setState({ status: "booting", session: null });
});

describe("a document whose next check still waits (#810)", () => {
  it("does not say that it differs, and says that one check waits", async () => {
    const { panel, row } = await documentsWith(WAITING);
    for (const label of ["Proforma invoice", "Packing list"]) {
      expect(row(label).getByText("Matches the PO")).toBeVisible();
      expect(
        row(label).getByText(
          "Checks: 1 passed, 0 found a difference, 1 waits for another document.",
        ),
      ).toBeVisible();
    }
    expect(panel.queryByText(/^Differs from the PO$/)).toBeNull();
    // The PO was read by the check that found a difference, and none of its own waits.
    expect(
      row("Customer PO").getByText("Checks: 2 passed, 1 found a difference."),
    ).toBeVisible();
  });

  it("counts several that wait", async () => {
    const { row } = await documentsWith([
      result(["CUSTOMER_PO", "PACKING_LIST"], "pass"),
      result(["PACKING_LIST", "AWB"], "pending"),
      result(["PACKING_LIST", "BILL_OF_LADING"], "overdue"),
    ]);
    expect(
      row("Packing list").getByText(
        "Checks: 1 passed, 0 found a difference, 2 wait for another document.",
      ),
    ).toBeVisible();
  });
});

describe("the chip of a document (#810)", () => {
  it("names what the document was compared with", async () => {
    const { row } = await documentsWith(COMPLETE);
    const chips = [
      ["Customer PO", "Matches Business Central"],
      ["Proforma invoice", "Matches the PO"],
      ["Packing list", "Differs from the PO"],
      ["Sales invoice", "Matches the proforma invoice"],
      ["Bill of lading", "Matches the packing list"],
    ] as const;
    for (const [label, words] of chips) {
      expect(row(label).getByText(words), label).toBeVisible();
    }
  });

  it("does not say that the PO differs from Business Central, because only the stock may be short", async () => {
    const { panel, row } = await documentsWith(WAITING);
    expect(
      row("Customer PO").getByText("A check found a difference"),
    ).toBeVisible();
    expect(panel.queryByText(/^Differs from/)).toBeNull();
  });

  it("claims no more than that nothing was found when a result does not name its sides", async () => {
    const { row } = await documentsWith([
      {
        ...result(["CUSTOMER_PO", "PACKING_LIST"], "pass"),
        pair: undefined,
      },
      result(["PACKING_LIST", "BILL_OF_LADING"], "pending"),
    ]);
    const packing = row("Packing list");
    expect(packing.getByText("No check found a difference")).toBeVisible();
    expect(
      packing.getByText(
        "Checks: 1 passed, 0 found a difference, 1 waits for another document.",
      ),
    ).toBeVisible();
  });
});

describe("the checks under a document (#810)", () => {
  const LABEL = "(sample result)";
  const tones = (lines: HTMLElement[]) =>
    lines.map((line) => [line.textContent, line.getAttribute("data-tone")]);

  it("say in words what their colour says, and nothing when they passed", async () => {
    const { row } = await documentsWith(WAITING);
    const rules = (label: string) => tones(row(label).getAllByRole("listitem"));
    expect(rules("Packing list")).toEqual([
      [
        `Packing List against Bill of Lading ${LABEL}: waits for an overdue document`,
        "destructive",
      ],
      [`Customer PO against Packing List ${LABEL}`, null],
    ]);
    // One that waits for a document still in time has no colour: nobody has to look at it.
    expect(rules("Proforma invoice")).toEqual([
      [
        `Proforma Invoice against Sales Invoice ${LABEL}: waits for a document`,
        null,
      ],
      [`Customer PO against Proforma Invoice ${LABEL}`, null],
    ]);
    expect(rules("Customer PO")[0]).toEqual([
      `Business Central against Business Central ${LABEL}: found a difference`,
      "warning",
    ]);
  });
});

describe("the count beside Checks (#810)", () => {
  it("has no colour while its checks only wait, and says how many do", async () => {
    await documentsWith([
      result(["CUSTOMER_PO", "PROFORMA_INVOICE"], "pass", "success"),
      result(["PROFORMA_INVOICE", "SALES_INVOICE"], "pending", "warning"),
    ]);
    expect(checksTab()).toHaveAccessibleDescription(
      "2 checks, none found a difference, 1 waits for a document",
    );
    expect(countOf(checksTab())).not.toHaveAttribute("data-alert");
  });

  it("takes the colour of a check whose document is overdue, and says why", async () => {
    await documentsWith([
      result(["CUSTOMER_PO", "PACKING_LIST"], "pass", "success"),
      result(["PACKING_LIST", "BILL_OF_LADING"], "overdue", "destructive"),
    ]);
    const words =
      "2 checks, none found a difference, 1 waits for an overdue document";
    expect(checksTab()).toHaveAccessibleDescription(words);
    expect(countOf(checksTab())).toHaveAttribute("title", words);
    expect(countOf(checksTab())).toHaveAttribute("data-alert", "destructive");
  });

  it("tells a difference, a wait and an overdue document apart", async () => {
    await documentsWith(WAITING);
    expect(checksTab()).toHaveAccessibleName(/^Checks\s*5$/);
    expect(checksTab()).toHaveAccessibleDescription(
      "5 checks, 1 found a difference, 1 waits for a document, 1 waits for an overdue document",
    );
  });
});

describe("the count beside Documents (#810)", () => {
  it("leaves out a document that is expected by a day", async () => {
    const { panel } = await documentsWith(WAITING, {
      documents: [
        paper("CUSTOMER_PO"),
        paper("PROFORMA_INVOICE"),
        paper("PACKING_LIST"),
        paper("BILL_OF_LADING", "expected"),
      ],
    });
    // The workflow answers after the tracker: wait for its day.
    expect(await panel.findByText("Expected by 8 Dec 2026")).toBeVisible();
    expect(screen.getByRole("tab", { name: /^Documents\s*3$/ })).toBeVisible();
  });
});

describe("a document of a sample order that waits for a person (#810)", () => {
  it("says why its fields cannot be confirmed, in true words", async () => {
    const { view, panel } = await documentsWith(COMPLETE, {
      toConfirm: true,
      documents: [paper("CUSTOMER_PO"), paper("PACKING_LIST", "to-confirm")],
    });
    expect(
      await panel.findByText(
        "The documents of a sample order were never uploaded, so their fields cannot be confirmed. The one that waits is marked To confirm in the list below.",
      ),
    ).toBeVisible();
    expect(panel.queryByText(/This build/)).toBeNull();
    expect(await axeViolations(view.container)).toEqual([]);
  });

  it("gives the same reason when the list cannot say which one waits", async () => {
    const { panel } = await documentsWith(COMPLETE, { toConfirm: true });
    expect(
      await panel.findByText(
        "The documents of a sample order were never uploaded, so their fields cannot be confirmed. The tracker does not say which one waits.",
      ),
    ).toBeVisible();
  });
});
