import type { RecordedMove } from "./recorded-move.js";

/** What a move does to the steps an order takes (`STARTER_SALES_STEPS`). */
interface StepsOfMove {
  /** The step it finishes. */
  readonly finishes?: string;
  /** The steps that are open again after it. */
  readonly reopens?: readonly string[];
}

/** A new move does not compile until it says here what it does to the steps. */
const STEPS_OF_MOVE: Readonly<Record<RecordedMove["type"], StepsOfMove>> = {
  // The flow of an entered order has its first two steps done from the start.
  ORDER_STARTED: {},
  FIELDS_CONFIRMED: { finishes: "fields-confirmed" },
  STOCK_CHECKED: { finishes: "stock-checked" },
  STOCK_CHECK_UNDONE: { reopens: ["stock-checked"] },
  // New figures need a new stock check, and an approval on the old ones is void.
  PO_REVISED: { reopens: ["stock-checked", "spr-approval"] },
  SPR_RAISED: {},
  SPR_RAISE_WITHDRAWN: {},
  SPR_APPROVED: { finishes: "spr-approval" },
  SPR_REJECTED: {},
  SPR_DECISION_UNDONE: { reopens: ["spr-approval"] },
  SALES_APPROVED: {},
  SALES_APPROVAL_UNDONE: {},
  PI_SENT: { finishes: "pi-sent" },
  PI_SEND_UNDONE: { reopens: ["pi-sent"] },
  PAYMENT_CONFIRMED: { finishes: "payment-confirmed" },
  PAYMENT_UNDONE: { reopens: ["payment-confirmed"] },
  PACKING_STARTED: { finishes: "packed" },
  PACKING_UNDONE: { reopens: ["packed"] },
  INVOICED: { finishes: "invoiced" },
  RELEASED: {},
  SHIPPING_DETAILS_SENT: {},
  SHIPPING_DOCUMENTS_RECEIVED: { finishes: "shipping-documents" },
  HOLD_RAISED: {},
  HOLD_CLEARED: {},
  CANCELLED: {},
};

/**
 * The move that finished each step, by the step's key: the last one that still
 * stands. A step that was opened again since has none. It says when a step was
 * finished and by whom, and not where the order is: that is the machine's to say.
 */
export function finishingMoves(
  moves: readonly RecordedMove[],
): ReadonlyMap<string, RecordedMove> {
  const finished = new Map<string, RecordedMove>();
  for (const move of moves) {
    const { finishes, reopens = [] } = STEPS_OF_MOVE[move.type];
    for (const step of reopens) finished.delete(step);
    if (finishes) finished.set(finishes, move);
  }
  return finished;
}
