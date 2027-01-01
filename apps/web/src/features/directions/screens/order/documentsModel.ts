import type {
  CheckResult,
  DocumentType,
  OrderFlowDocument,
  OrderStep,
} from "@orderpilot/shared";
import type { StatusKind } from "@/components/kit/StatusChip";
import { checkKind } from "./checkKind";
import { comparisonOf, type Comparison } from "./comparedWith";

export interface OrderDocumentRow extends Comparison {
  /** The id the checks cite. */
  id: string;
  type: DocumentType;
  passed: number;
  failed: number;
  /** The checks that read it and still wait for another document, late or not. */
  waiting: number;
  /** The rules that read it, those that did not pass first, each with the kind its check is drawn in. */
  rules: {
    id: string;
    label: string;
    outcome: CheckResult["outcome"];
    kind: StatusKind;
  }[];
  /** What the workflow knows of the same document: its number, when it came or is due, and whether a person has confirmed it. */
  flow?: OrderFlowDocument;
  /**
   * A paper the order has not got: `made` says its step is done though no copy
   * is on record; `shipping` says it stands for either shipping paper.
   */
  pending?: { made: boolean; shipping: boolean };
}

/** False for a document that is still to come, whether a day is known for it or not. */
export function hasCome(row: OrderDocumentRow): boolean {
  return !row.pending && row.flow?.status !== "expected";
}

/** A document and what the checks that read it say. With no check it is one that nobody has compared. */
function rowOf(
  id: string,
  type: DocumentType,
  readBy: readonly CheckResult[] = [],
): OrderDocumentRow {
  const count = (outcome: CheckResult["outcome"]) =>
    readBy.filter((check) => check.outcome === outcome).length;
  return {
    id,
    type,
    ...comparisonOf(type, readBy),
    passed: count("pass"),
    failed: count("fail"),
    waiting: count("pending") + count("overdue"),
    rules: readBy
      .map((check) => ({
        id: check.id,
        label: check.ruleLabel,
        outcome: check.outcome,
        kind: checkKind(check),
      }))
      .sort(
        (a, b) => Number(a.outcome === "pass") - Number(b.outcome === "pass"),
      ),
  };
}

/**
 * The documents of an order, read from what the checks cite as their evidence.
 * Nothing is invented: a document appears when a check read it, and the
 * customer's PO always appears because the order exists. Its state is what the
 * checks about it say (`comparisonOf`). Whether a document waits for a person
 * to confirm it is the order's fact, not a document's: the tracker does not say
 * which one, so no document is marked.
 */
export function documentsOf(
  checks: readonly CheckResult[],
  options: { orderNo: string },
): OrderDocumentRow[] {
  const read = new Map<string, { type: DocumentType; by: CheckResult[] }>();
  for (const check of checks) {
    for (const { documentId, documentType } of check.evidence) {
      const document = read.get(documentId) ?? { type: documentType, by: [] };
      if (!document.by.includes(check)) document.by.push(check);
      read.set(documentId, document);
    }
  }
  const rows = [...read].map(([id, { type, by }]) => rowOf(id, type, by));
  if (!rows.some((row) => row.type === "CUSTOMER_PO")) {
    rows.push(rowOf(`${options.orderNo}-customer-po`, "CUSTOMER_PO"));
  }
  // The customer's PO leads, then the rest in the order the checks met them.
  return rows.sort(
    (a, b) =>
      Number(b.type === "CUSTOMER_PO") - Number(a.type === "CUSTOMER_PO"),
  );
}

/**
 * The documents the workflow knows (received, waiting for a person, still
 * expected) set against what the checks read. A workflow document takes the
 * checked row of its own type, so one document is one row; one the checks never
 * read is a row with no rules; a checked document the workflow does not list
 * keeps its row. The customer's PO still leads.
 */
export function withFlow(
  rows: readonly OrderDocumentRow[],
  flow: readonly OrderFlowDocument[],
): OrderDocumentRow[] {
  if (flow.length === 0) return [...rows];
  const claimed = new Set<string>();
  const merged: OrderDocumentRow[] = flow.map((document) => {
    const checked = rows.find(
      (row) => row.type === document.type && !claimed.has(row.id),
    );
    if (checked) {
      claimed.add(checked.id);
      return { ...checked, flow: document };
    }
    return { ...rowOf(document.id, document.type), flow: document };
  });
  const rest = rows.filter((row) => !claimed.has(row.id));
  return [...merged, ...rest].sort(
    (a, b) =>
      Number(b.type === "CUSTOMER_PO") - Number(a.type === "CUSTOMER_PO"),
  );
}

/**
 * The papers a sales order is built from, in the order they are made, each with
 * the workflow step that makes it. A kind may be read as more than one type (a
 * shipping paper is an AWB or a bill of lading).
 */
const EXPECTED_KINDS: readonly {
  types: readonly DocumentType[];
  step: string;
  shipping?: true;
}[] = [
  { types: ["CUSTOMER_PO"], step: "po-received" },
  { types: ["PROFORMA_INVOICE"], step: "pi-sent" },
  { types: ["PACKING_LIST"], step: "invoiced" },
  { types: ["SALES_INVOICE"], step: "invoiced" },
  {
    types: ["AWB", "BILL_OF_LADING"],
    step: "shipping-documents",
    shipping: true,
  },
];

/** Where each type sits in the order the papers are made; anything else comes last. */
const SEQUENCE: readonly DocumentType[] = [
  "CUSTOMER_PO",
  "PROFORMA_INVOICE",
  "PAYMENT_ADVICE",
  "PACKING_LIST",
  "SALES_INVOICE",
  "AWB",
  "BILL_OF_LADING",
];

const placeOf = (type: DocumentType): number => {
  const at = SEQUENCE.indexOf(type);
  return at < 0 ? SEQUENCE.length : at;
};

/**
 * Adds the papers an order has not got yet, so the list says what is still to
 * come as well as what is there: the customer PO, proforma invoice, packing
 * list, invoice, and AWB or bill of lading. It needs the workflow's record,
 * which lists every document the order has: without it nothing can be said of
 * what is missing, so the rows are left as they are. A paper whose step the
 * workflow marks done but which has no copy on record says exactly that, and
 * not "not yet made".
 */
export function withPending(
  rows: readonly OrderDocumentRow[],
  flow: { steps: readonly OrderStep[] } | undefined,
): OrderDocumentRow[] {
  if (!flow) return [...rows];
  const added: OrderDocumentRow[] = [];
  for (const kind of EXPECTED_KINDS) {
    if (rows.some((row) => kind.types.includes(row.type))) continue;
    const first = kind.types[0];
    if (!first) continue;
    const made = flow.steps.some(
      (step) => step.key === kind.step && step.state === "done",
    );
    added.push({
      ...rowOf(`pending-${first}`, first),
      pending: { made, shipping: kind.shipping === true },
    });
  }
  return [...rows, ...added].sort((a, b) => placeOf(a.type) - placeOf(b.type));
}
