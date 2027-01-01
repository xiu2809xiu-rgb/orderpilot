import type { OrderFlow } from "@orderpilot/shared";

/**
 * Whether an order stands still until the customer sends a revised PO: the
 * product manager said that the stock is short, and nothing else holds it. The
 * hold is the workflow's own state, read from its flow and never worked out from
 * the stock here.
 */
export function waitsForRevisedPo(flow: OrderFlow | undefined): boolean {
  const check = flow?.stockCheck;
  return check?.stockCoversOrder === false && check.cancellable;
}
