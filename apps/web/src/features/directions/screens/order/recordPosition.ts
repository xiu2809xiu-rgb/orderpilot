import type { OrderStep, Role } from "@orderpilot/shared";
import { ALL_DONE } from "../orders/orderRow";
import { POSITION_OF_STEP } from "./stepBegan";

/**
 * The workflow has one step for the shipping papers, and three teams have it in
 * turn. In the journey each of the three is a step of its own: the warehouse
 * hands the goods to the forwarder, Support tells the customer, and Logistics
 * follows the air waybill and the permit.
 */
const POSITION_OF_PAPERS: Partial<Record<Role, number>> = {
  WAREHOUSE: 7,
  SUPPORT: 8,
  LOGISTICS: 9,
};

/**
 * Which of the journey's nine steps an order is at, read from the workflow's
 * record: 1 to 9, 10 when nothing is left to do, or null for a step this page
 * does not know, which the caller says nothing about rather than guess.
 */
export function positionInRecord(
  steps: readonly Pick<OrderStep, "key" | "state" | "ownerRole">[],
): number | null {
  const current = steps.find((step) => step.state === "current");
  if (current?.key === "shipping-documents") {
    return POSITION_OF_PAPERS[current.ownerRole] ?? null;
  }
  if (current) return POSITION_OF_STEP.get(current.key) ?? null;
  const over =
    steps.length > 0 &&
    steps.every((step) => step.state === "done" || step.state === "skipped");
  return over ? ALL_DONE : null;
}
