// Where a record comes from: an order, an SPR or a task. It has a file of its
// own, with no import but the record number, because the tasks, the checks and
// the lists all ask it, and `orders.ts` already leads back to `checks.ts`.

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
 * Where the running numbers of the sample SPRs start. A sample's number has the
 * form of a stored SPR's and carries a day of the last weeks, today too. With
 * one range for both, two SPRs could share a number, and so a page, and a
 * person could decide the wrong one (ADR 0135). No day has 9,000 real SPRs.
 * The rest of a sample's number is its order's.
 */
export const SAMPLE_SPR_SEQUENCE_FROM = 9001;

/** Which of the two an SPR's number names. */
export function sprSourceOf(recordNo: string): OrderSource {
  const number = parseRecordNumber(recordNo);
  return number?.type === "SPR" && number.sequence >= SAMPLE_SPR_SEQUENCE_FROM
    ? "sample"
    : "stored";
}

/**
 * Which of the two a task is. A task about an order is what its order is. One
 * that names no order is about an SPR raised from stock, whose own number says
 * it, or else a stored record. The API counts by this and the screens label by
 * it, so the two cannot disagree.
 */
export function taskSourceOf(task: {
  readonly orderNo: string | null;
  readonly ref?: { readonly recordNo: string } | null | undefined;
}): OrderSource {
  if (task.orderNo !== null) return orderSourceOf(task.orderNo);
  return task.ref ? sprSourceOf(task.ref.recordNo) : "stored";
}
