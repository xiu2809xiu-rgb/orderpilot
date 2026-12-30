import type { OrderCaptureState, OrderSource } from "@orderpilot/shared";

export interface OrderFactsLine {
  readonly lineNo: number;
  /** The item's Business Central number. */
  readonly itemNo: string;
  readonly description: string;
  readonly quantity: string;
  readonly unitPrice: string;
  /** What is left to ship on the line. */
  readonly qtyToShip: string;
}

/** Set when a line wanted more than the item had. Only a sample carries one today. */
export interface OrderFactsShortfall {
  readonly itemNo: string;
  readonly ordered: string;
  readonly availableStock: string;
  readonly shortBy: string;
  /** The purchase order an approved SPR raised for the rest, or null while it waits. */
  readonly coveredBy: string | null;
}

/** What is late and since when, as the tracker counts it. */
export interface OrderFactsOverdue {
  readonly daysOverdue: number;
  /** The document or the piece of work that is late: "AWB", "Payment". */
  readonly what: string;
  readonly dueDate: string;
}

/**
 * One order as everything else asks for it, whether it is a sample or a stored
 * row. Neither kind invents what it does not have: a sample has no capture
 * state, and a stored order has no owner and carries no workflow status. The
 * pages lay area 2's label over a submitted one with `inItsWorkflow` (ADR 0073).
 */
export interface OrderFacts {
  readonly orderNo: string;
  readonly source: OrderSource;
  readonly captureState: OrderCaptureState | null;
  readonly customerNo: string;
  /** The name the source knows, or null: a stored order carries none, master data supplies it. */
  readonly customerName: string | null;
  readonly externalDocumentNo: string;
  readonly orderDate: string;
  readonly shipmentDate: string | null;
  readonly currencyCode: string;
  readonly prepaymentPercent: string;
  readonly navisionNo: string | null;
  /** Counts the saves of a stored order. Null for a sample: it cannot be edited. */
  readonly version: number | null;
  /** The PO version a stored order holds now (ADR 0074). Null for a sample. */
  readonly poVersionNo: number | null;
  /** Area 2's label as text, or null when the order has no workflow. */
  readonly workflowStatus: string | null;
  readonly total: string;
  readonly lines: readonly OrderFactsLine[];
  readonly stockShortfall: OrderFactsShortfall | null;
  readonly overdue: OrderFactsOverdue | null;
}
