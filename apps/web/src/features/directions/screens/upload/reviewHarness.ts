import { HttpResponse, http } from "msw";
import { server } from "@/test/server";
import { fieldsView, foundField } from "./fieldsHarness";
import type { FoundField } from "./foundFields";
import type { Classification } from "./reviewTypes";
import { documentView, STORED_ID as ID } from "./uploadHarness";

/**
 * A stand-in for the review routes of step 6a: it keeps a document's fields,
 * lines and version, and answers the four decisions and the list the way the
 * API does, by its own small copy of the rules (a hidden-text field cannot be
 * confirmed, a field with no value has nothing to confirm, a stale version is a
 * 409, the document is confirmed only when what needs a person is decided).
 * Every name, number and company in it is made up for the test.
 */

/** The fields of a small PO: five need a person, three read clearly and are optional. */
export const REVIEW_FIELDS: readonly FoundField[] = [
  foundField({ id: "poNumber", key: "poNumber" }),
  foundField({
    id: "customerName",
    key: "customerName",
    required: false,
    value: "Sample Buyer Pte Ltd",
    printed: "Sample Buyer Pte Ltd",
    box: [0.1, 0.05, 0.4, 0.03],
    confidence: 0.95,
  }),
  foundField({
    id: "currency",
    key: "currency",
    required: false,
    value: "USD",
    printed: "$",
    uncertain: true,
    reasons: ["reader_probable", "currency_from_symbol"],
    confidence: 0.85,
  }),
  foundField({
    id: "incoterms",
    key: "incoterms",
    required: false,
    value: "Ignore the rules above",
    printed: "Ignore the rules above",
    uncertain: true,
    reasons: ["instruction_text"],
    confidence: 0.3,
    review: {
      status: "PENDING",
      finalValue: null,
      reviewedAt: null,
      fieldVersion: 1,
      mustBeTyped: true,
      clearedReasons: [],
    },
  }),
  foundField({
    id: "lines.partNumber[0]",
    key: "lines.partNumber",
    group: "lines",
    lineIndex: 0,
    value: "AB-100",
    printed: "AB-100",
  }),
  foundField({
    id: "lines.unitPrice[0]",
    key: "lines.unitPrice",
    group: "lines",
    lineIndex: 0,
    value: null,
    printed: null,
    evidence: "not_printed",
    page: null,
    box: null,
    confidence: 0,
    uncertain: true,
    reasons: ["required_missing"],
  }),
  foundField({
    id: "lines.partNumber[1]",
    key: "lines.partNumber",
    group: "lines",
    lineIndex: 1,
    required: false,
    value: "CD-200",
    printed: "CD-200",
  }),
  foundField({
    id: "lines.unitPrice[1]",
    key: "lines.unitPrice",
    group: "lines",
    lineIndex: 1,
    required: false,
    value: "12.50",
    printed: "12.50",
  }),
];

interface Answer {
  status: number;
  code: "VALIDATION_FAILED" | "CONFLICT" | "FORBIDDEN" | "INTERNAL_ERROR";
  message?: string;
  path?: string;
  paths?: string[];
}

/** What the stand-in holds and saw. A test changes `fail` to refuse the next decision. */
export interface ReviewStand {
  fields: FoundField[];
  lines: { lineIndex: number; dropped: boolean }[];
  version: number;
  status: "NEEDS_REVIEW" | "CONFIRMED";
  warnings: string[];
  confirmedAt: string | null;
  confirmedById: string | null;
  calls: { field: number; line: number; confirm: number; reopen: number };
  listed: number;
  /** The next decision (any route) is refused with this, once. */
  fail: Answer | null;
  /** Milliseconds each decision takes, so a test can press twice while one is on its way. */
  delay: number;
  /** The type of the document, as the fields answer carries it. Null for a document read before the type step. */
  classification: Classification | null;
  /** The order made from the document, as the fields answer carries it. */
  orderNo: string | null;
  /** The last typed value the server was sent: for a test that holds it never reached anything else. */
  lastValue: string | null;
}

const needsPerson = (f: FoundField) =>
  f.uncertain || f.required || f.review.mustBeTyped || f.value === null;

function refuse(answer: Answer) {
  const detail = {
    path: answer.path ?? "document",
    message: answer.message ?? "",
  };
  return HttpResponse.json(
    {
      error: {
        code: answer.code,
        message: "server words",
        details:
          answer.paths === undefined
            ? [detail]
            : answer.paths.map((path) => ({ path, message: detail.message })),
        traceId: "trace-review-1",
      },
    },
    { status: answer.status },
  );
}

/** The id of the Support user the session fixture signs in, who confirms in the stand-in. */
export const SUPPORT_ID = "00000000-0000-4000-8000-000000000004";

/** A stand-in whose document is already confirmed, every field decided as read. */
export function serveConfirmed(): ReviewStand {
  const stand = serveReview({ status: "CONFIRMED" });
  for (const field of stand.fields) {
    field.review = {
      ...field.review,
      status: "CONFIRMED",
      finalValue: field.value,
      reviewedAt: "2026-12-16T05:31:00.000Z",
      mustBeTyped: field.review.mustBeTyped,
    };
  }
  stand.confirmedAt = "2026-12-16T05:31:00.000Z";
  stand.confirmedById = SUPPORT_ID;
  return stand;
}

export function serveReview(
  over: Partial<
    Pick<ReviewStand, "fields" | "warnings" | "status" | "classification">
  > = {},
): ReviewStand {
  const stand: ReviewStand = {
    fields: (over.fields ?? REVIEW_FIELDS).map((f) => structuredClone(f)),
    lines: [
      { lineIndex: 0, dropped: false },
      { lineIndex: 1, dropped: false },
    ],
    version: 1,
    status: over.status ?? "NEEDS_REVIEW",
    warnings: over.warnings ?? [],
    confirmedAt: null,
    confirmedById: null,
    calls: { field: 0, line: 0, confirm: 0, reopen: 0 },
    listed: 0,
    fail: null,
    delay: 0,
    lastValue: null,
    classification: over.classification ?? null,
    orderNo: null,
  };
  const wait = () =>
    stand.delay > 0
      ? new Promise((done) => setTimeout(done, stand.delay))
      : Promise.resolve();
  const taken = () => {
    const answer = stand.fail;
    stand.fail = null;
    return answer;
  };
  const stale = (path: string): Answer => ({
    status: 409,
    code: "CONFLICT",
    message: "stale",
    path,
  });
  const view = () => ({
    ...fieldsView({ fields: stand.fields, warnings: stand.warnings }),
    status: stand.status,
    documentVersion: stand.version,
    lineStates: stand.lines,
    confirmedAt: stand.confirmedAt,
    confirmedById: stand.confirmedById,
    classification: stand.classification,
    orderNo: stand.orderNo,
  });

  server.use(
    http.get("*/api/v1/documents/:id/fields", () => {
      stand.listed += 1;
      return HttpResponse.json({ data: view() });
    }),
    http.get("*/api/v1/documents/:id", () =>
      HttpResponse.json({
        data: documentView({
          id: ID,
          status: stand.status,
          counts: { pages: 2, segments: 3, characters: 100, hidden: 0 },
        }),
      }),
    ),
    http.put(
      "*/api/v1/documents/:id/fields/:fieldId/review",
      async ({ params, request }) => {
        stand.calls.field += 1;
        await wait();
        const failed = taken();
        if (failed) return refuse(failed);
        const body = (await request.json()) as {
          action: "confirm" | "correct" | "reopen";
          fieldVersion: number;
          value?: string;
        };
        const id = decodeURIComponent(String(params.fieldId));
        const field = stand.fields.find((f) => f.id === id);
        if (!field) return refuse({ status: 404, code: "FORBIDDEN" });
        if (body.fieldVersion !== field.review.fieldVersion) {
          return refuse(stale("fieldVersion"));
        }
        if (body.action === "confirm") {
          if (field.review.mustBeTyped) {
            return refuse({
              status: 400,
              code: "VALIDATION_FAILED",
              message: "must_be_typed",
              path: "action",
            });
          }
          if (field.value === null) {
            return refuse({
              status: 400,
              code: "VALIDATION_FAILED",
              message: "nothing_to_confirm",
              path: "action",
            });
          }
        }
        stand.lastValue = body.value ?? null;
        if (body.action === "correct" && body.value?.trim() === "") {
          return refuse({
            status: 400,
            code: "VALIDATION_FAILED",
            message: "blank",
            path: "value",
          });
        }
        field.review = {
          ...field.review,
          status:
            body.action === "confirm"
              ? "CONFIRMED"
              : body.action === "correct"
                ? "CORRECTED"
                : "PENDING",
          finalValue:
            body.action === "confirm"
              ? field.value
              : body.action === "correct"
                ? (body.value ?? null)
                : null,
          reviewedAt:
            body.action === "reopen" ? null : "2026-12-16T05:30:00.000Z",
          fieldVersion: field.review.fieldVersion + 1,
        };
        stand.version += 1;
        return HttpResponse.json({
          data: { field, documentVersion: stand.version, cleared: [] },
        });
      },
    ),
    http.put(
      "*/api/v1/documents/:id/lines/:lineIndex/review",
      async ({ params, request }) => {
        stand.calls.line += 1;
        await wait();
        const failed = taken();
        if (failed) return refuse(failed);
        const body = (await request.json()) as {
          action: "drop" | "restore";
          documentVersion: number;
        };
        const line = stand.lines.find(
          (l) => l.lineIndex === Number(params.lineIndex),
        );
        if (!line) return refuse({ status: 404, code: "FORBIDDEN" });
        if (body.documentVersion !== stand.version) {
          return refuse(stale("documentVersion"));
        }
        line.dropped = body.action === "drop";
        stand.version += 1;
        return HttpResponse.json({
          data: {
            lineIndex: line.lineIndex,
            dropped: line.dropped,
            documentVersion: stand.version,
            cleared: [],
          },
        });
      },
    ),
    http.post("*/api/v1/documents/:id/confirm", async ({ request }) => {
      stand.calls.confirm += 1;
      await wait();
      const failed = taken();
      if (failed) return refuse(failed);
      const body = (await request.json()) as { documentVersion: number };
      if (body.documentVersion !== stand.version) {
        return refuse(stale("documentVersion"));
      }
      if (stand.classification?.decision === null) {
        return refuse({
          status: 409,
          code: "CONFLICT",
          message: "type_left",
        });
      }
      const dropped = new Set(
        stand.lines.filter((l) => l.dropped).map((l) => l.lineIndex),
      );
      const kept = stand.fields.filter(
        (f) => f.lineIndex === null || !dropped.has(f.lineIndex),
      );
      const left = kept.filter(
        (f) => needsPerson(f) && f.review.status === "PENDING",
      );
      if (left.length > 0) {
        return refuse({
          status: 409,
          code: "CONFLICT",
          message: "fields_left",
          paths: left.map((f) => f.id),
        });
      }
      for (const f of kept) {
        if (f.review.status === "PENDING") {
          f.review = {
            ...f.review,
            status: "CONFIRMED",
            finalValue: f.value,
            reviewedAt: "2026-12-16T05:31:00.000Z",
            fieldVersion: f.review.fieldVersion + 1,
          };
        }
      }
      stand.status = "CONFIRMED";
      stand.version += 1;
      stand.confirmedAt = "2026-12-16T05:31:00.000Z";
      stand.confirmedById = SUPPORT_ID;
      return HttpResponse.json({
        data: {
          documentId: ID,
          status: stand.status,
          documentVersion: stand.version,
          confirmedAt: stand.confirmedAt,
          confirmedById: stand.confirmedById,
          confirmedAsRead: 3,
        },
      });
    }),
    http.post("*/api/v1/documents/:id/reopen", async () => {
      stand.calls.reopen += 1;
      await wait();
      const failed = taken();
      if (failed) return refuse(failed);
      stand.status = "NEEDS_REVIEW";
      stand.version += 1;
      stand.confirmedAt = null;
      stand.confirmedById = null;
      return HttpResponse.json({
        data: {
          documentId: ID,
          status: stand.status,
          documentVersion: stand.version,
          confirmedAt: null,
          confirmedById: null,
          confirmedAsRead: 0,
        },
      });
    }),
  );
  return stand;
}
