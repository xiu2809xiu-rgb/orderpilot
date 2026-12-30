// Area 3's contracts (Iok Teck): check rules and results, exceptions, the
// tracker, an order's timeline and the five KPIs. The base (D-1) fixes the
// shapes; the rules, tolerances, exception flow and formulas are area 3's to
// write. Everything the routes return today is mock data and says so in
// `meta.mock`.
//
// Order status is area 2's. Here a status is only the label area 2 reports:
// `{ code, label }` with a code this package does not enumerate.

import { z } from "zod";
import { mixedPageEnvelope, pageMetaSchema } from "./envelope.js";
import { maskedFieldSchema } from "./governance/masking.js";
import { decimalStringSchema } from "./money.js";
import { documentTypeSchema } from "./order.js";
import { orderSourceSchema } from "./order-source.js";
import { roleSchema } from "./roles.js";

/** Stamped on every response that is not computed from real events yet. */
export const mockMetaSchema = z.object({ mock: z.literal(true) });

/** `{ data, meta: { mock: true } }` for one mock record. */
export function mockEnvelope<T extends z.ZodType>(data: T) {
  return z.object({ data, meta: mockMetaSchema });
}

/** `{ data, meta: { page, pageSize, total, mock: true } }` for a page of mock records. */
export function mockPageEnvelope<T extends z.ZodType>(item: T) {
  return z.object({
    data: z.array(item),
    meta: pageMetaSchema.extend(mockMetaSchema.shape),
  });
}

// ---- Check results ---------------------------------------------------------

/**
 * `pending` and `overdue` are for a document cross-check whose second
 * document has not come: there is nothing yet to compare, so the check is
 * neither a pass nor a fail. `overdue` is `pending` past the document's due
 * date.
 */
export const CHECK_OUTCOMES = ["pass", "fail", "pending", "overdue"] as const;
export const checkOutcomeSchema = z.enum(CHECK_OUTCOMES);
export type CheckOutcome = z.infer<typeof checkOutcomeSchema>;

/** The colour a check's chip draws in, when its outcome's own colour is not the right word for it. */
export const CHECK_CHIP_KINDS = [
  "success",
  "warning",
  "destructive",
  "info",
] as const;
export const checkChipKindSchema = z.enum(CHECK_CHIP_KINDS);
export type CheckChipKind = z.infer<typeof checkChipKindSchema>;

/**
 * One of the two sides a cross-check compares, by its own number: a real
 * document (`type` is one of `DOCUMENT_TYPES`), or a system of record such as
 * Business Central, which prints no document and carries no number.
 */
export const checkDocumentRefSchema = z.object({
  type: z.string().min(1),
  /** What it is, in words, such as "Customer PO" or "Business Central". */
  label: z.string().min(1),
  /** The short form a table column heading uses, such as "PO". */
  shortLabel: z.string().min(1),
  /** The number printed on it, or null for a system, or while it has not come. */
  number: z.string().nullable(),
});
export type CheckDocumentRef = z.infer<typeof checkDocumentRefSchema>;

/** One item line of a document cross-check's table: what each side prints for it. */
export const checkLineResultSchema = z.object({
  fromItemNo: z.string().min(1),
  fromDescription: z.string().min(1),
  fromQuantity: z.string().nullable(),
  fromPrice: z.string().nullable(),
  toItemNo: z.string().min(1),
  toDescription: z.string().min(1),
  toQuantity: z.string().nullable(),
  toPrice: z.string().nullable(),
  matched: z.boolean(),
  /** What a person should do about a line that does not match, such as "Revise PI". */
  action: z.string().nullable(),
});
export type CheckLineResult = z.infer<typeof checkLineResultSchema>;

/**
 * One line under a failed document cross-check's title that names what
 * differs: the two sides' own values, and a short note of which item and
 * which field, such as "I-0256 unit price variance". A check with more than
 * one unmatched line carries one of these for each, so every mismatch is
 * named, not only the first. `unit` is "money" for a value the Checks tab
 * prints with its currency code; any other value prints as it came.
 */
export const checkMismatchSchema = z.object({
  fromLabel: z.string().min(1),
  fromValue: z.string().min(1),
  toLabel: z.string().min(1),
  toValue: z.string().min(1),
  note: z.string().min(1),
  unit: z.enum(["money", "plain"]),
});
export type CheckMismatch = z.infer<typeof checkMismatchSchema>;

/**
 * One row of a document cross-check's table, when it compares two documents
 * by what each prints rather than item by item, such as a packing list's
 * carton count against a bill of lading's. Takes the Checks tab's table over
 * `lines`, when a check sets both.
 */
export const checkFieldResultSchema = z.object({
  label: z.string().min(1),
  fromValue: z.string().min(1),
  toValue: z.string().min(1),
  matched: z.boolean(),
  /** What a person should do about a field that does not match, such as "Check Carrier". */
  action: z.string().nullable(),
  /**
   * Overrides the Result column's own word for a matched row, such as
   * "Covered" for live inventory, where "Match" says nothing about what was
   * checked. Null keeps the usual "Match".
   */
  resultLabel: z.string().nullable().optional(),
  /**
   * Set when `label` is an item's own description, not a field's name: the
   * Checks tab then prints the number under it, the way a document
   * cross-check's own item columns do, rather than as plain text.
   */
  itemNo: z.string().nullable().optional(),
});
export type CheckFieldResult = z.infer<typeof checkFieldResultSchema>;

/** The field table's own column headings, when the usual "Field / On X / On Y" do not fit a check. */
export const checkFieldColumnsSchema = z.object({
  label: z.string().min(1),
  from: z.string().min(1),
  to: z.string().min(1),
});
export type CheckFieldColumns = z.infer<typeof checkFieldColumnsSchema>;

/** Asks the Checks tab to put the document missing (`upload.document`) before this check's own action button. */
export const checkUploadSchema = z.object({
  label: z.string().min(1),
  document: documentTypeSchema,
});
export type CheckUpload = z.infer<typeof checkUploadSchema>;

/** A tolerance is configuration, and its value is shown in every result. */
export const toleranceSchema = z.object({
  /** What it measures, in words, such as "Quantity difference (units)". */
  label: z.string().min(1),
  /** A decimal string, "0" for an exact match. */
  value: z.string().min(1),
});
export type Tolerance = z.infer<typeof toleranceSchema>;

/** A pointer to the document and field a result was read from. */
export const evidenceRefSchema = z.object({
  documentId: z.string().min(1),
  documentType: documentTypeSchema,
  /** The line or field, such as "line 2: quantity". */
  location: z.string().min(1),
  value: z.string(),
});
export type EvidenceRef = z.infer<typeof evidenceRefSchema>;

/**
 * What one rule says about one order: pass or fail, what was expected, what
 * was found, the tolerance and the evidence. Business Central numbers identify the
 * parties and items, never names.
 */
export const checkResultSchema = z.object({
  id: z.string().min(1),
  /** The rule's stable name. Mock results use the `mock.` prefix. */
  ruleId: z.string().min(1),
  ruleLabel: z.string().min(1),
  orderNo: z.string().min(1),
  outcome: checkOutcomeSchema,
  expected: z.string(),
  actual: z.string(),
  tolerance: toleranceSchema,
  evidence: z.array(evidenceRefSchema),
  checkedAt: z.iso.datetime(),
  /** The Checks tab's own grouping, such as "document-cross-check". Absent for a check with no group. */
  group: z.string().optional(),
  /** Overrides the outcome's own word on the chip, such as "Mismatch" for a failed document cross-check. */
  statusLabel: z.string().optional(),
  /** Overrides the outcome's own colour, when the outcome's colour is not the right word for this check. */
  chipKind: checkChipKindSchema.optional(),
  /** The two documents a document cross-check compares, by number, for the Checks tab's title. */
  pair: z
    .object({ from: checkDocumentRefSchema, to: checkDocumentRefSchema })
    .optional(),
  /** The line under the title: a total, a unit count, or why the pair cannot be compared yet. */
  summary: z.string().optional(),
  /** In its place, for a failed document cross-check: every line that differs between the two sides. */
  mismatches: z.array(checkMismatchSchema).optional(),
  /** One row per item, when the check compares two documents line by line. */
  lines: z.array(checkLineResultSchema).optional(),
  /**
   * Which of `lines`' value columns to print: the usual quantity (and price,
   * where a line carries one); "amount" prints only the money column, for a
   * check that compares what two documents bill, not what they ship;
   * "price" prints only the money column too, for a check against a
   * catalogue price rather than a quantity.
   */
  lineValue: z.enum(["qtyPrice", "amount", "price"]).optional(),
  /** A field-by-field table, for a check that compares two documents by what each prints, not by item. */
  fields: z.array(checkFieldResultSchema).optional(),
  /** Overrides the field table's own column headings. */
  fieldColumns: checkFieldColumnsSchema.optional(),
  /** Shown instead of a result table while a document this check needs has not come. */
  upload: checkUploadSchema.optional(),
  /**
   * The PO version this result ran on. Null or missing means it was not
   * recorded: no check has run on a stored order, and sample results leave it null.
   */
  poVersionNo: z.int().min(1).nullable().optional(),
});
export type CheckResult = z.infer<typeof checkResultSchema>;

/**
 * What area 3 reports to area 2 when a check finishes (event
 * `check.completed`). Area 2's state machine decides what a failure holds up;
 * this payload carries no instruction. The event name is a proposal until the
 * team agrees the event contract in Week 3.
 */
export const checkCompletedSchema = z.object({
  event: z.literal("check.completed"),
  orderNo: z.string().min(1),
  ruleId: z.string().min(1),
  outcome: checkOutcomeSchema,
  resultId: z.string().min(1),
  evidence: z.array(evidenceRefSchema),
});
export type CheckCompleted = z.infer<typeof checkCompletedSchema>;

// ---- Exceptions ------------------------------------------------------------

/** Only the first and last states. Area 3 adds the ones between (assign, escalate). */
export const EXCEPTION_STATES = ["OPEN", "RESOLVED"] as const;
export const exceptionStateSchema = z.enum(EXCEPTION_STATES);
export type ExceptionState = z.infer<typeof exceptionStateSchema>;

/**
 * One failed check waiting for a person, as the server builds it: what
 * differs, by how much, who should fix it, with the values in plain form.
 */
export const unmaskedExceptionSchema = z.object({
  id: z.string().min(1),
  orderNo: z.string().min(1),
  customerNo: z.string().min(1),
  customerName: z.string().min(1),
  ruleId: z.string().min(1),
  ruleLabel: z.string().min(1),
  /**
   * What differs, in a sentence. It names no money figure, because it goes to
   * every role that reads the queue (#291): the figures are in the values.
   */
  summary: z.string().min(1),
  expected: z.string(),
  actual: z.string(),
  difference: z.string(),
  tolerance: toleranceSchema,
  /** The role who should fix it. */
  fixBy: roleSchema,
  state: exceptionStateSchema,
  openedAt: z.iso.datetime(),
});
export type UnmaskedCheckException = z.infer<typeof unmaskedExceptionSchema>;

/**
 * What the exceptions queue sends (#291): the row, with its expected, found
 * and difference values masked for the role of the person asking. A price
 * check's values are money, so they follow the selling price's rule, as an
 * order's value does; a quantity or a date is shown to every role that reads
 * the queue. The unmasked row above keeps the plain values for the server's
 * own use; only what leaves the server is masked. The plain names stay,
 * because they are what every screen reads.
 */
export const exceptionSchema = unmaskedExceptionSchema.extend({
  expected: maskedFieldSchema,
  actual: maskedFieldSchema,
  difference: maskedFieldSchema,
});
export type CheckException = z.infer<typeof exceptionSchema>;

// ---- Order status, as area 2 reports it -------------------------------------

/** The code is area 2's and opaque here. The label is what the screens show. */
export const reportedStatusSchema = z.object({
  code: z.string().min(1),
  label: z.string().min(1),
});
export type ReportedStatus = z.infer<typeof reportedStatusSchema>;

// ---- The tracker -----------------------------------------------------------

export const overdueFlagSchema = z.object({
  overdue: z.boolean(),
  daysOverdue: z.int().min(0),
  /** Why, in words, when overdue. */
  reason: z.string().nullable(),
});
export type OverdueFlag = z.infer<typeof overdueFlagSchema>;

/** A tracker row as the server builds it, with the order's value in plain form. */
export const unmaskedTrackerOrderSchema = z.object({
  orderNo: z.string().min(1),
  externalDocumentNo: z.string().min(1),
  customerNo: z.string().min(1),
  customerName: z.string().min(1),
  status: reportedStatusSchema,
  ownerRole: roleSchema,
  overdue: overdueFlagSchema,
  openExceptions: z.int().min(0),
  shipmentDate: z.iso.date().nullable(),
  orderDate: z.iso.date(),
  /** The order's value, in `currencyCode`. */
  amount: decimalStringSchema.optional(),
  currencyCode: z.string().length(3).optional(),
});
export type UnmaskedTrackerOrder = z.infer<typeof unmaskedTrackerOrderSchema>;

/**
 * What the tracker list sends (#291): the row, with the order's value masked
 * for the role of the person asking, as the Orders page masks it, since a
 * total gives the prices away. The unmasked row above keeps the plain figure
 * for the server's own use; only what leaves the server is masked. The plain
 * name stays, because it is what every screen reads.
 */
export const trackerOrderSchema = unmaskedTrackerOrderSchema.extend({
  amount: maskedFieldSchema.optional(),
});
export type TrackerOrder = z.infer<typeof trackerOrderSchema>;

export const TRACKER_SORT_COLUMNS = [
  "orderNo",
  "customerName",
  "orderDate",
  "shipmentDate",
  "amount",
] as const;

export const trackerQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(25),
  search: z.string().trim().max(100).optional(),
  sort: z.enum(TRACKER_SORT_COLUMNS).optional(),
  direction: z.enum(["asc", "desc"]).optional(),
  overdue: z.enum(["true", "false"]).optional(),
  /** "true" keeps the orders still open, as the status reader reports them. */
  open: z.enum(["true", "false"]).optional(),
  /** "true" keeps the orders with a document waiting for a person to confirm it. */
  documentToConfirm: z.enum(["true", "false"]).optional(),
  /** "true" keeps only the orders with at least one open exception. */
  exceptionsOnly: z.enum(["true", "false"]).optional(),
  /**
   * The status codes to keep, separated by commas: one for a tile, several for
   * a flow step that holds more than one.
   */
  status: z.string().trim().min(1).max(400).optional(),
  ownerRole: roleSchema.optional(),
});
export type TrackerQuery = z.infer<typeof trackerQuerySchema>;

export const trackerListSchema = mockPageEnvelope(trackerOrderSchema);

// ---- The sales flow ---------------------------------------------------------

/** The brief's nine sales steps, in order. */
export const SALES_FLOW_STEP_IDS = [
  "poIn",
  "stock",
  "pi",
  "payment",
  "pack",
  "documents",
  "forwarder",
  "customerTold",
  "awbAndPermit",
] as const;
export type SalesFlowStepId = (typeof SALES_FLOW_STEP_IDS)[number];

/** Open orders at each step. `statuses` is the tracker filter that opens them. */
export const salesFlowSchema = z.object({
  openOrders: z.int().min(0),
  steps: z.array(
    z.object({
      id: z.enum(SALES_FLOW_STEP_IDS),
      statuses: z.array(z.string().min(1)).min(1),
      count: z.int().min(0),
    }),
  ),
});
export type SalesFlow = z.infer<typeof salesFlowSchema>;

export const salesFlowResponseSchema = mockEnvelope(salesFlowSchema);

// ---- An order's timeline ----------------------------------------------------

export const timelineStepSchema = z.object({
  id: z.string().min(1),
  at: z.iso.datetime(),
  /** Who did it: a role, or "System" for an automatic step. */
  actor: z.string().min(1),
  title: z.string().min(1),
  /** What the step changed, in our own words: "Payment confirmed: packing released". */
  effect: z.string().min(1),
  /** True for the order's current step. */
  current: z.boolean(),
});
export type TimelineStep = z.infer<typeof timelineStepSchema>;

/** A candidate with a similar name but another Business Central number. */
export const possibleMatchSchema = z.object({
  no: z.string().min(1),
  name: z.string().min(1),
});

/**
 * A party or item on the documents, matched to master data by its Business Central
 * number. Names are shown, never used to match. A look-alike name is listed
 * as a possible match for a person to look at.
 */
export const masterMatchSchema = z.object({
  kind: z.enum(["customer", "item"]),
  /** The number as printed on the document. */
  printedNo: z.string().min(1),
  /** The name as printed on the document. */
  printedName: z.string().min(1),
  matchedNo: z.string().min(1).nullable(),
  matchedName: z.string().min(1).nullable(),
  possibleMatches: z.array(possibleMatchSchema),
});
export type MasterMatch = z.infer<typeof masterMatchSchema>;

export const orderTimelineSchema = z.object({
  orderNo: z.string().min(1),
  externalDocumentNo: z.string().min(1),
  customerNo: z.string().min(1),
  customerName: z.string().min(1),
  status: reportedStatusSchema,
  ownerRole: roleSchema,
  overdue: overdueFlagSchema,
  steps: z.array(timelineStepSchema),
  checks: z.array(checkResultSchema),
  matches: z.array(masterMatchSchema),
});
export type OrderTimeline = z.infer<typeof orderTimelineSchema>;

export const orderTimelineResponseSchema = mockEnvelope(orderTimelineSchema);

// ---- The exceptions queue ---------------------------------------------------

/**
 * A page of the queue, with a quick search over order, customer, rule and
 * summary, and over the values the person asking may see (#291).
 */
export const exceptionQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(25),
  search: z.string().trim().max(100).optional(),
  /** Leave out for the open ones: the queue is the work waiting. ALL keeps every state. */
  state: z.enum([...EXCEPTION_STATES, "ALL"]).optional(),
  /** Keeps the exceptions of stored orders, or those of the samples. Leave out for both. */
  source: orderSourceSchema.optional(),
});
export type ExceptionQuery = z.infer<typeof exceptionQuerySchema>;

export const exceptionQueueSchema = mixedPageEnvelope(exceptionSchema);

// ---- The five KPIs ----------------------------------------------------------

/** Spectra's five measures ([success metrics](../../../docs/design-thinking/success-metrics.md)). */
export const KPI_IDS = [
  "processingTime",
  "manualTouches",
  "dataEntryErrors",
  "approvalTurnaround",
  "overdueOrders",
] as const;
export const kpiIdSchema = z.enum(KPI_IDS);
export type KpiId = z.infer<typeof kpiIdSchema>;

export const kpiSchema = z.object({
  id: kpiIdSchema,
  label: z.string().min(1),
  unit: z.string().min(1),
  /** Today's way of working, from the protocol. A lab estimate. */
  manual: z.number(),
  /** With OrderPilot, from the protocol. A lab estimate. */
  withOrderPilot: z.number(),
  /** True when a lower number is better. */
  lowerIsBetter: z.boolean(),
  /** How it is calculated, in words. Draft wording for area 3 to own. */
  definition: z.string().min(1),
  /** Where the team wants it to be. A fixture value. */
  target: z.number().optional(),
  /** One value per week, oldest first, for the twelve weeks to the reference date. */
  weekly: z
    .array(z.object({ weekStart: z.iso.date(), value: z.number() }))
    .optional(),
});
export type Kpi = z.infer<typeof kpiSchema>;

export const kpiSetSchema = z.object({
  /** Always true until Spectra gives real numbers (Q-7). */
  labEstimate: z.literal(true),
  note: z.string().min(1),
  measures: z.array(kpiSchema).length(KPI_IDS.length),
});
export type KpiSet = z.infer<typeof kpiSetSchema>;

export const kpiResponseSchema = mockEnvelope(kpiSetSchema);
