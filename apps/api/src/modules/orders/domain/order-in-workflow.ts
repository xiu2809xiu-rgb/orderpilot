import type { OrderStanding } from "../../workflows/workflow-order-status-reader.js";
import type { OrderFacts } from "./order-facts.js";

/** Only a submitted order can have a workflow. A sample has no capture state, so it is never one. */
export function mayHaveWorkflow(
  facts: Pick<OrderFacts, "captureState">,
): boolean {
  return facts.captureState === "submitted";
}

/**
 * An order as its workflow has it: the state in area 2's words, and nothing left
 * to ship once its goods have left or it was cancelled (#773). The stored row
 * says neither. One that no workflow runs has no state, and all of it to ship.
 */
export function inItsWorkflow(
  facts: OrderFacts,
  standing: OrderStanding | undefined,
): OrderFacts {
  return {
    ...facts,
    workflowStatus: standing?.label ?? null,
    lines:
      standing?.goodsLeft === "none"
        ? facts.lines.map((line) => ({ ...line, qtyToShip: "0" }))
        : facts.lines,
  };
}
