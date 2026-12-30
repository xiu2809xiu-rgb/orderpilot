import { DOCUMENT_TYPES_READ_NOW } from "@orderpilot/shared";
import type { ReadableDocumentType } from "@orderpilot/shared";
import { HttpResponse, http } from "msw";
import { server } from "@/test/server";
import type { Classification } from "./reviewTypes";
import { documentView, STORED_ID as ID } from "./uploadHarness";

/**
 * A stand-in for the type routes of A-1: it keeps one document's type, its
 * decision, its version and its status, and answers the document, the type
 * decision, Confirm the document and Reopen by its own small copy of the rules
 * (a type read from hidden text cannot be confirmed, only chosen; Confirm the
 * document waits for the type; a stale version is a 409). Every name in it is
 * made up for the test.
 */

/** The id of the Support user the session fixture signs in. */
const SUPPORT_ID = "00000000-0000-4000-8000-000000000004";

/** What the AI read: a proforma invoice, clearly, from its title on page 1. */
export function classification(
  over: Partial<Classification> = {},
): Classification {
  return {
    type: "PROFORMA_INVOICE",
    confidence: 0.92,
    uncertain: false,
    reasons: [],
    mustBeChosen: false,
    page: 1,
    box: [0.1, 0.05, 0.4, 0.04],
    segmentIds: ["s1"],
    reader: {
      mock: true,
      model: "mock-ai-rules",
      promptVersion: "classify-document-1",
      readAt: "2026-12-22T04:00:05.000Z",
    },
    decision: null,
    ...over,
  };
}

interface Answer {
  status: number;
  code: "VALIDATION_FAILED" | "CONFLICT" | "FORBIDDEN" | "INTERNAL_ERROR";
  message?: string;
}

export interface TypeStand {
  classification: Classification;
  status: "NEEDS_REVIEW" | "CONFIRMED" | "EXTRACTING";
  version: number;
  fieldsRead: boolean;
  /** The type the stored fields were read as: a customer PO unless a test says otherwise. */
  readAs: ReadableDocumentType;
  /** The bodies of the type decisions the stand-in was sent, in order. */
  bodies: Record<string, unknown>[];
  calls: { type: number; confirm: number; reopen: number; read: number };
  /** The next decision (any route) is refused with this, once. */
  fail: Answer | null;
  /** The answer to a type decision waits for this, so a test can look meanwhile. */
  hold: Promise<void> | null;
  /** The same for every reading of the document. */
  holdRead: Promise<void> | null;
}

function refuse(answer: Answer) {
  return HttpResponse.json(
    {
      error: {
        code: answer.code,
        message: "server words",
        details: [{ path: "action", message: answer.message ?? "" }],
        traceId: "trace-type-1",
      },
    },
    { status: answer.status },
  );
}

export function serveType(
  over: {
    classification?: Classification;
    status?: TypeStand["status"];
    fieldsRead?: boolean;
    /** The type the fields were read as, when fields are stored. */
    readAs?: ReadableDocumentType;
    name?: string;
  } = {},
): TypeStand {
  const stand: TypeStand = {
    classification: over.classification ?? classification(),
    status: over.status ?? "NEEDS_REVIEW",
    version: 1,
    fieldsRead: over.fieldsRead ?? false,
    readAs: over.readAs ?? "CUSTOMER_PO",
    bodies: [],
    calls: { type: 0, confirm: 0, reopen: 0, read: 0 },
    fail: null,
    hold: null,
    holdRead: null,
  };
  const taken = () => {
    const answer = stand.fail;
    stand.fail = null;
    return answer;
  };
  const decide = (type: Classification["type"]) => {
    stand.classification = {
      ...stand.classification,
      decision: {
        type,
        decidedAt: "2026-12-22T05:00:00.000Z",
        decidedById: SUPPORT_ID,
      },
    };
  };
  const stale = (): Answer => ({
    status: 409,
    code: "CONFLICT",
    message: "stale",
  });

  server.use(
    http.get("*/api/v1/documents/:id", async () => {
      stand.calls.read += 1;
      await stand.holdRead;
      return HttpResponse.json({
        data: documentView({
          id: ID,
          name: over.name ?? "pi.pdf",
          status: stand.status,
          documentVersion: stand.version,
          classification: stand.classification,
          fieldsRead: stand.fieldsRead,
          fieldsReadAs: stand.fieldsRead ? stand.readAs : null,
          counts: { pages: 1, segments: 12, characters: 240, hidden: 0 },
        }),
      });
    }),
    http.put("*/api/v1/documents/:id/type", async ({ request }) => {
      stand.calls.type += 1;
      const body = (await request.json()) as {
        action: "confirm" | "change";
        type?: Classification["type"];
        documentVersion: number;
      };
      stand.bodies.push(body);
      await stand.hold;
      const failed = taken();
      if (failed) return refuse(failed);
      if (body.documentVersion !== stand.version) return refuse(stale());
      const { mustBeChosen, type: read } = stand.classification;
      if (body.action === "confirm") {
        if (mustBeChosen) {
          return refuse({
            status: 400,
            code: "VALIDATION_FAILED",
            message: "must_be_chosen",
          });
        }
        decide(read);
      } else if (body.type) {
        decide(body.type);
      }
      // A decision for a type that is read now, with no fields stored, starts reading them, whether it confirms or changes.
      const decided = stand.classification.decision?.type;
      const started =
        decided !== undefined &&
        (DOCUMENT_TYPES_READ_NOW as readonly string[]).includes(decided) &&
        !stand.fieldsRead;
      if (started) stand.status = "EXTRACTING";
      stand.version += 1;
      return HttpResponse.json({
        data: {
          documentId: ID,
          status: stand.status,
          documentVersion: stand.version,
          classification: stand.classification,
          fieldsStarted: started,
        },
      });
    }),
    http.post("*/api/v1/documents/:id/confirm", () => {
      stand.calls.confirm += 1;
      const failed = taken();
      if (failed) return refuse(failed);
      if (stand.classification.decision === null) {
        return refuse({
          status: 409,
          code: "CONFLICT",
          message: "type_left",
        });
      }
      const decidedType = stand.classification.decision.type;
      const readNow = (DOCUMENT_TYPES_READ_NOW as readonly string[]).includes(
        decidedType,
      );
      if (readNow && !(stand.fieldsRead && stand.readAs === decidedType)) {
        return refuse({
          status: 409,
          code: "CONFLICT",
          message: "not_read_as_type",
        });
      }
      stand.status = "CONFIRMED";
      stand.version += 1;
      return HttpResponse.json({
        data: {
          documentId: ID,
          status: stand.status,
          documentVersion: stand.version,
          confirmedAt: "2026-12-22T05:05:00.000Z",
          confirmedById: SUPPORT_ID,
          confirmedAsRead: 0,
        },
      });
    }),
    http.post("*/api/v1/documents/:id/reopen", () => {
      stand.calls.reopen += 1;
      stand.status = "NEEDS_REVIEW";
      stand.version += 1;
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
