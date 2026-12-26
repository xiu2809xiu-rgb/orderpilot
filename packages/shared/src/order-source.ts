// Where an order's record comes from. It has a file of its own, with no import
// but the record number, because the tasks, the checks and the orders list all
// ask it, and `orders.ts` already leads back to `checks.ts`.

import { z } from "zod";
import { parseRecordNumber } from "./record-number.js";

/** `stored`: OrderPilot holds it. `sample`: one of the demo's generated orders. */
export const ORDER_SOURCES = ["sample", "stored"] as const;
export const orderSourceSchema = z.enum(ORDER_SOURCES);
export type OrderSource = z.infer<typeof orderSourceSchema>;

/**
 * Which of the two an order number names. A stored order has an OrderPilot
 * record number, `SO-20261213-0001`, and a sample does not: `SO-0001`. A task
 * or an exception is as real as the order it is about. A parse, not a prefix
 * test: both start with `SO-`.
 */
export function orderSourceOf(orderNo: string): OrderSource {
  return parseRecordNumber(orderNo) === null ? "sample" : "stored";
}

/**
 * Which of the two a task is. Every sample task names its order: one that names
 * none, such as a request raised from stock, is a stored record. The API counts
 * by this and the screens label by it, so the two cannot disagree.
 */
export function taskSourceOf(task: {
  readonly orderNo: string | null;
}): OrderSource {
  return task.orderNo === null ? "stored" : orderSourceOf(task.orderNo);
}
