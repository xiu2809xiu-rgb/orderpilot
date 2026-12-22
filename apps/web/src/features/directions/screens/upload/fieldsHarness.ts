import { HttpResponse, http } from "msw";
import { server } from "@/test/server";
import type { FoundField } from "./foundFields";

/**
 * Stand-ins for GET /documents/:id/fields. Every name, number and company in
 * them is made up for the test.
 */

/** One field as the route answers it. A test overrides what it is about. */
export function foundField(over: Partial<FoundField> = {}): FoundField {
  return {
    id: "poNumber",
    key: "poNumber",
    group: "header",
    lineIndex: null,
    required: true,
    value: "PO-DEMO-1001",
    printed: "PO-DEMO-1001",
    claimed: null,
    evidence: "exact",
    segmentIds: ["s1"],
    page: 1,
    box: [0.1, 0.1, 0.3, 0.03],
    confidence: 0.98,
    uncertain: false,
    reasons: ["found_where_pointed"],
    // Nobody has decided anything yet: the page of the decisions is step 6b.
    review: {
      status: "PENDING",
      finalValue: null,
      reviewedAt: null,
      fieldVersion: 1,
      mustBeTyped: false,
      clearedReasons: [],
    },
    ...over,
  };
}

/**
 * Eight fields over two pages, in the order a person reviews them: four the
 * reader is sure of (one on page 2), one to check on page 1 (a currency taken
 * from a symbol), one to check on page 2 (payment terms the reader was unsure
 * of), one that is not on the page at all with the reader's words (incoterms),
 * and one required field that is missing (the first line's unit price).
 */
export const SAMPLE_FIELDS: readonly FoundField[] = [
  foundField({
    id: "customerName",
    key: "customerName",
    value: "Sample Buyer Pte Ltd",
    printed: "Sample Buyer Pte Ltd",
    box: [0.1, 0.05, 0.4, 0.03],
    confidence: 0.95,
  }),
  foundField(),
  foundField({
    id: "currency",
    key: "currency",
    value: "USD",
    printed: "$",
    evidence: "relocated",
    box: [0.7, 0.2, 0.05, 0.03],
    confidence: 0.85,
    uncertain: true,
    reasons: ["reader_probable", "currency_from_symbol"],
  }),
  foundField({
    id: "incoterms",
    key: "incoterms",
    required: false,
    value: null,
    printed: null,
    claimed: "FOB Singapore",
    evidence: "absent",
    segmentIds: [],
    page: null,
    box: null,
    confidence: 0.4,
    uncertain: true,
    reasons: ["not_found_on_page"],
  }),
  foundField({
    id: "lines.partNumber[0]",
    key: "lines.partNumber",
    group: "lines",
    lineIndex: 0,
    value: "AB-100",
    printed: "AB-100",
    box: [0.1, 0.4, 0.15, 0.02],
    confidence: 0.95,
  }),
  foundField({
    id: "lines.unitPrice[0]",
    key: "lines.unitPrice",
    group: "lines",
    lineIndex: 0,
    value: null,
    printed: null,
    evidence: "not_printed",
    segmentIds: [],
    page: null,
    box: null,
    confidence: 0,
    uncertain: true,
    reasons: ["required_missing"],
  }),
  foundField({
    id: "paymentTerms",
    key: "paymentTerms",
    required: false,
    value: "Net 30 days",
    printed: "Net 30 days",
    page: 2,
    box: [0.1, 0.3, 0.3, 0.03],
    confidence: 0.6,
    uncertain: true,
    reasons: ["reader_unsure"],
  }),
  foundField({
    id: "total",
    key: "total",
    group: "totals",
    required: false,
    value: "5,000.00",
    printed: "5,000.00",
    page: 2,
    box: [0.6, 0.8, 0.2, 0.03],
    confidence: 0.97,
    reasons: ["total_adds_up"],
  }),
];

/** The answer of the route for these fields, in the order the server reviews them. The list splits them itself. */
export function fieldsView(
  over: {
    fields?: readonly FoundField[];
    warnings?: readonly string[];
    mock?: boolean;
    model?: string;
    modelRead?: unknown;
    classification?: unknown;
  } = {},
) {
  return {
    documentId: "0192b2b0-0000-7000-8000-000000000a01",
    status: "NEEDS_REVIEW",
    documentVersion: 1,
    confirmedAt: null,
    confirmedById: null,
    lineStates: [{ lineIndex: 0, dropped: false }],
    reader: {
      mock: over.mock ?? true,
      model: over.model ?? "mock-ai-rules",
      promptVersion: "po-extraction-1",
      readAt: "2026-12-14T04:00:05.000Z",
    },
    lines: 1,
    warnings: over.warnings ?? [],
    fields: over.fields ?? SAMPLE_FIELDS,
    modelRead: over.modelRead ?? null,
    classification: over.classification ?? null,
  };
}

/** What the stand-in saw of requests for the fields. */
export interface SeenFields {
  count: number;
}

/**
 * Answers GET /documents/:id/fields with these fields, or with an error
 * envelope of this status. Returns how often it was asked.
 */
export function serveFields(
  answer: {
    status?: number;
    code?: string;
    traceId?: string;
    view?: ReturnType<typeof fieldsView>;
  } = {},
): SeenFields {
  const seen: SeenFields = { count: 0 };
  server.use(
    http.get("*/api/v1/documents/:id/fields", () => {
      seen.count += 1;
      if (answer.status !== undefined && answer.status >= 400) {
        return HttpResponse.json(
          {
            error: {
              code: answer.code ?? "INTERNAL_ERROR",
              message: "server message",
              details: null,
              traceId: answer.traceId ?? "trace-fields-1",
            },
          },
          { status: answer.status },
        );
      }
      return HttpResponse.json({ data: answer.view ?? fieldsView() });
    }),
  );
  return seen;
}
