import { TRANSITION_EVENTS, type OrderEvent } from "./order-state-machine.js";

/** One move of an order as the state machine recorded it: what, when and who. */
export interface RecordedMove {
  readonly type: OrderEvent["type"];
  readonly at: Date;
  /**
   * Who made it. When the system passed on what a person did, as with a
   * submitted order, it is that person. Null when the system acted alone.
   */
  readonly person: string | null;
  /** Why an SPR was rejected, or an order held or cancelled. */
  readonly reason: string | null;
  /** What else the machine keeps of a move of this kind. */
  readonly data: Readonly<Record<string, string>>;
}

/** Every kind of move there is: the start of an order, and what the table can do to it. */
export const RECORDED_MOVES: readonly RecordedMove["type"][] = [
  "ORDER_STARTED",
  ...TRANSITION_EVENTS,
];
