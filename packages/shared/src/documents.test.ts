import { describe, expect, it } from "vitest";
import {
  DOCUMENT_BLOCKED_REASONS,
  DOCUMENT_FAILED_REASONS,
  DOCUMENT_LIMITS,
  DOCUMENT_REASON_CODES,
  DOCUMENT_REFUSALS,
  DOCUMENT_REFUSED_REASONS,
  DOCUMENT_RETRIES_MAX,
  DOCUMENT_UNSUPPORTED_REASONS,
  DOCUMENT_STATUSES,
  DOCUMENT_UNFINISHED_STATUSES,
  DOCUMENT_WORKING_STATUSES,
  DOCUMENT_STEP_KEYS,
  DOCUMENT_FILE_MEDIA_TYPE,
  DOCUMENT_HIDDEN_REASONS,
  DOCUMENT_LEGIBILITIES,
  documentPageLayoutSchema,
  documentSegmentFlagSchema,
  DOCUMENT_KINDS,
  DOCUMENT_KIND_IDS,
  DOCUMENT_STATES,
  LISTED_DOCUMENT_STATUSES,
  documentListQuerySchema,
  documentListRowSchema,
  documentStateOf,
  statusesInState,
  documentKindOf,
  documentReasonSchema,
  isWorkingDocument,
  documentFilePath,
  documentPath,
  documentRoutes,
  documentSegmentSchema,
  documentUploadSchema,
  documentViewSchema,
  isUnfinishedDocument,
} from "./documents.js";

const hasDuplicates = (list: readonly string[]): boolean =>
  new Set(list).size !== list.length;

describe("the document lists", () => {
  it("hold no duplicate", () => {
    expect(hasDuplicates(DOCUMENT_STATUSES)).toBe(false);
    expect(hasDuplicates(DOCUMENT_REFUSALS)).toBe(false);
  });

  it("name the refusals the web words, including the two that are not file errors", () => {
    for (const code of ["too_large", "rate_limited", "interrupted"]) {
      expect(DOCUMENT_REFUSALS).toContain(code);
    }
  });

  it("call exactly the five statuses with a person or a job still to act unfinished, and READ, UNSUPPORTED, REFUSED, BLOCKED_BY_POLICY and FAILED finished", () => {
    expect([...DOCUMENT_UNFINISHED_STATUSES]).toEqual([
      "UPLOADED",
      "READING",
      "CLASSIFYING",
      "EXTRACTING",
      "NEEDS_REVIEW",
    ]);
    for (const status of DOCUMENT_STATUSES) {
      expect(isUnfinishedDocument(status), status).toBe(
        DOCUMENT_UNFINISHED_STATUSES.some((s) => s === status),
      );
    }
    for (const finished of [
      "READ",
      "UNSUPPORTED",
      "REFUSED",
      "FAILED",
      "BLOCKED_BY_POLICY",
    ] as const) {
      expect(isUnfinishedDocument(finished), finished).toBe(false);
    }
    expect(isUnfinishedDocument("CONFIRMED")).toBe(false);
    expect(isUnfinishedDocument("FAILED")).toBe(false);
  });

  it("call UPLOADED, READING, CLASSIFYING and EXTRACTING the working statuses a page polls on, and no resting one", () => {
    expect([...DOCUMENT_WORKING_STATUSES]).toEqual([
      "UPLOADED",
      "READING",
      "CLASSIFYING",
      "EXTRACTING",
    ]);
    for (const status of DOCUMENT_STATUSES) {
      expect(isWorkingDocument(status), status).toBe(
        DOCUMENT_WORKING_STATUSES.some((s) => s === status),
      );
    }
    expect(isWorkingDocument("NEEDS_REVIEW")).toBe(false);
  });

  it("list the four steps a page draws", () => {
    expect([...DOCUMENT_STEP_KEYS]).toEqual([
      "stored",
      "read",
      "type",
      "fields",
    ]);
  });

  it("fix the limits the screens and the server share", () => {
    expect(DOCUMENT_LIMITS).toEqual({
      maxBytes: 10_485_760,
      minBytes: 100,
      fileNameMax: 120,
      fingerprintLength: 12,
    });
  });
});

describe("the kinds of file the upload takes", () => {
  it("are the five of CLAUDE.md, each with its media type, extensions and default size limit", () => {
    expect(
      Object.fromEntries(
        Object.entries(DOCUMENT_KINDS).map(([kind, row]) => [
          kind,
          [row.mediaType, [...row.extensions], row.defaultMaxBytes],
        ]),
      ),
    ).toEqual({
      pdf: ["application/pdf", ["pdf"], 10 * 1_048_576],
      png: ["image/png", ["png"], 8 * 1_048_576],
      jpeg: ["image/jpeg", ["jpg", "jpeg"], 8 * 1_048_576],
      xlsx: [
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        ["xlsx"],
        5 * 1_048_576,
      ],
      csv: ["text/csv", ["csv"], 2 * 1_048_576],
    });
  });

  it("are found by the media type, matched exactly", () => {
    expect(documentKindOf("image/png")).toBe("png");
    expect(documentKindOf("image/png; charset=x")).toBeUndefined();
    expect(
      documentKindOf("application/vnd.ms-excel.sheet.macroEnabled.12"),
    ).toBeUndefined();
  });

  it("name the new refusals and reasons", () => {
    for (const code of [
      "not_png",
      "not_jpeg",
      "not_xlsx",
      "not_csv",
      "zip_bomb",
      "macro",
      "formula_in_csv",
    ]) {
      expect(DOCUMENT_REFUSALS).toContain(code);
    }
    expect(DOCUMENT_UNSUPPORTED_REASONS).toContain("needs_vision");
    expect(DOCUMENT_UNSUPPORTED_REASONS).toContain("no_cells");
    expect(DOCUMENT_HIDDEN_REASONS).toContain("hidden_cell");
  });
});

describe("the reasons a document was not read", () => {
  it("hold no duplicate, and name each group once", () => {
    expect(hasDuplicates(DOCUMENT_REASON_CODES)).toBe(false);
    expect(DOCUMENT_REASON_CODES).toHaveLength(
      DOCUMENT_REFUSED_REASONS.length +
        DOCUMENT_UNSUPPORTED_REASONS.length +
        DOCUMENT_BLOCKED_REASONS.length +
        DOCUMENT_FAILED_REASONS.length,
    );
  });

  it("parse every code, and name each in one list only: a code left out of the spread would read back as no reason", () => {
    const lists = [
      DOCUMENT_REFUSED_REASONS,
      DOCUMENT_UNSUPPORTED_REASONS,
      DOCUMENT_BLOCKED_REASONS,
      DOCUMENT_FAILED_REASONS,
    ] as const;
    for (const code of DOCUMENT_REASON_CODES) {
      expect(documentReasonSchema.safeParse(code).success, code).toBe(true);
      expect(
        lists.filter((list) => (list as readonly string[]).includes(code)),
        code,
      ).toHaveLength(1);
    }
    for (const list of lists) {
      for (const code of list) expect(DOCUMENT_REASON_CODES).toContain(code);
    }
  });

  it("put the new codes in the group of the status that holds them", () => {
    expect([...DOCUMENT_UNSUPPORTED_REASONS]).toEqual(
      expect.arrayContaining(["too_long", "too_many_lines"]),
    );
    expect([...DOCUMENT_BLOCKED_REASONS]).toEqual(["ai_not_allowed"]);
    expect([...DOCUMENT_FAILED_REASONS]).toEqual(
      expect.arrayContaining([
        "ai_unavailable",
        "ai_timed_out",
        "ai_key_refused",
        "ai_bad_answer",
        "ai_daily_limit",
        "fields_error",
      ]),
    );
  });

  it("let a failed document be read again three times", () => {
    expect(DOCUMENT_RETRIES_MAX).toBe(3);
  });
});

describe("the pages of a read document", () => {
  const segment = {
    id: "s12",
    row: 3,
    box: [0.1, 0.2, 0.3, 0.02],
    fontSize: 11,
    flags: [{ flag: "hidden", reason: "white_text" }, { flag: "rotated" }],
  };

  it("carry the id, box and flags of a segment and nothing it says", () => {
    expect(documentSegmentSchema.parse(segment)).toEqual(segment);
    expect(Object.keys(documentSegmentSchema.shape).sort()).toEqual([
      "box",
      "flags",
      "fontSize",
      "id",
      "row",
    ]);
  });

  it("refuse an id that is not s and a number, and a reason that is not known", () => {
    expect(
      documentSegmentSchema.safeParse({ ...segment, id: "x1" }).success,
    ).toBe(false);
    expect(
      documentSegmentSchema.safeParse({ ...segment, id: "s0" }).success,
    ).toBe(false);
    expect(
      documentSegmentSchema.safeParse({
        ...segment,
        flags: [{ flag: "hidden", reason: "because" }],
      }).success,
    ).toBe(false);
  });
});

describe("a document's view and its type (A-1)", () => {
  const view = {
    id: "0198a3c2-4b1e-7c4a-9f10-2d3e4f5a6b7c",
    name: "a.pdf",
    byteSize: 10,
    fingerprint: "abcd",
    status: "NEEDS_REVIEW",
    attested: true,
    createdAt: "2026-12-14T08:00:00.000Z",
    reasonCode: null,
    traceId: null,
    objectDeleted: false,
    steps: [{ key: "type", state: "done", startedAt: null, finishedAt: null }],
    counts: null,
    canRetry: false,
    vision: null,
    documentVersion: 2,
    classification: null,
    fieldsRead: false,
    fieldsReadAs: null,
    orderNo: null,
  };
  const classification = {
    type: "PACKING_LIST",
    confidence: 0.95,
    uncertain: false,
    reasons: ["found_where_pointed"],
    mustBeChosen: false,
    page: 1,
    box: [0.1, 0.1, 0.2, 0.02],
    segmentIds: ["s1"],
    reader: {
      mock: true,
      model: "mock-llm-1",
      promptVersion: "classify-document/1",
      readAt: "2026-12-14T08:00:00.000Z",
    },
    decision: null,
  };

  it("parses with no type, and with one, and tells whether fields were read", () => {
    expect(documentViewSchema.parse(view).classification).toBeNull();
    const typed = documentViewSchema.parse({ ...view, classification });
    expect(typed.classification?.type).toBe("PACKING_LIST");
    expect(typed.fieldsRead).toBe(false);
    expect(typed.fieldsReadAs).toBeNull();
    expect(
      documentViewSchema.parse({
        ...view,
        fieldsRead: true,
        fieldsReadAs: "PACKING_LIST",
      }).fieldsReadAs,
    ).toBe("PACKING_LIST");
    expect(
      documentViewSchema.safeParse({ ...view, fieldsReadAs: "AWB" }).success,
    ).toBe(false);
  });

  it("refuses a view with no version, and a type that is certain", () => {
    expect(
      documentViewSchema.safeParse({ ...view, documentVersion: 0 }).success,
    ).toBe(false);
    expect(
      documentViewSchema.safeParse({
        ...view,
        classification: { ...classification, confidence: 1 },
      }).success,
    ).toBe(false);
  });
});

describe("the upload route", () => {
  it("is a raw PDF POST that sends the CSRF header", () => {
    expect(documentRoutes.upload).toMatchObject({
      method: "POST",
      path: "/documents",
      csrf: true,
      rawContentType: "application/pdf",
    });
  });

  it("answers a document with a duplicate flag, and no storage key or whole hash", () => {
    expect(Object.keys(documentUploadSchema.shape).sort()).toEqual([
      "attested",
      "byteSize",
      "canRetry",
      "classification",
      "counts",
      "createdAt",
      "documentVersion",
      "duplicate",
      "fieldsRead",
      "fieldsReadAs",
      "fingerprint",
      "id",
      "name",
      "objectDeleted",
      "orderNo",
      "reasonCode",
      "status",
      "steps",
      "traceId",
      "vision",
    ]);
  });

  it("builds the path of one document", () => {
    expect(documentPath("abc")).toBe("/api/v1/documents/abc");
  });

  it("builds the path of a document's stored file, and names the one media type it is sent as", () => {
    expect(documentFilePath("abc")).toBe("/api/v1/documents/abc/file");
    expect(DOCUMENT_FILE_MEDIA_TYPE).toBe("application/pdf");
    // The upload takes the same type: one constant for what goes in and what comes out.
    expect(documentRoutes.upload.rawContentType).toBe(DOCUMENT_FILE_MEDIA_TYPE);
  });
});

describe("the reasons and flags of a document read from a picture (ADR 0085)", () => {
  it("names the new reasons, each in one list only", () => {
    expect(DOCUMENT_REFUSED_REASONS).toContain("image_too_large");
    expect(DOCUMENT_UNSUPPORTED_REASONS).toContain("scan_too_long");
    expect(DOCUMENT_UNSUPPORTED_REASONS).toContain("nothing_legible");
    for (const code of [
      "image_too_large",
      "scan_too_long",
      "nothing_legible",
    ]) {
      expect(documentReasonSchema.safeParse(code).success, code).toBe(true);
    }
  });

  it("carries the legibility of a line a model read, and nothing else", () => {
    for (const legibility of DOCUMENT_LEGIBILITIES) {
      expect(
        documentSegmentFlagSchema.safeParse({ flag: "model_read", legibility })
          .success,
      ).toBe(true);
    }
    expect(
      documentSegmentFlagSchema.safeParse({
        flag: "model_read",
        legibility: "excellent",
      }).success,
    ).toBe(false);
  });

  it("reads a page stored before the vision reader as read from the text layer", () => {
    const page = documentPageLayoutSchema.parse({
      pageNo: 1,
      widthPt: 595,
      heightPt: 842,
      rotation: 0,
      segments: [],
    });
    expect(page.readBy).toBe("TEXT_LAYER");
  });
});

describe("the six states of the Documents page", () => {
  it("places every status but DELETED in exactly one of the six states, and DELETED in none", () => {
    for (const status of DOCUMENT_STATUSES) {
      const state = documentStateOf(status);
      if (status === "DELETED") expect(state).toBeNull();
      else expect(DOCUMENT_STATES, status).toContain(state);
    }
  });

  it("lists every status but DELETED, and the six states' statuses add up to that list with none twice", () => {
    expect(LISTED_DOCUMENT_STATUSES).toHaveLength(DOCUMENT_STATUSES.length - 1);
    expect(LISTED_DOCUMENT_STATUSES).not.toContain("DELETED");
    const all = DOCUMENT_STATES.flatMap((state) => [...statusesInState(state)]);
    expect(hasDuplicates(all)).toBe(false);
    expect([...all].sort()).toEqual([...LISTED_DOCUMENT_STATUSES].sort());
  });

  it("puts READ, REFUSED and BLOCKED_BY_POLICY in unsupported and FAILED alone in failed", () => {
    for (const status of [
      "READ",
      "REFUSED",
      "BLOCKED_BY_POLICY",
      "UNSUPPORTED",
    ] as const) {
      expect(documentStateOf(status), status).toBe("unsupported");
    }
    expect(statusesInState("failed")).toEqual(["FAILED"]);
  });

  it("takes page 1 and 25 by default, and refuses page 0, a page size of 201, NEEDS_REVIEW and DELETED as a state", () => {
    expect(documentListQuerySchema.parse({})).toEqual({
      page: 1,
      pageSize: 25,
    });
    expect(documentListQuerySchema.safeParse({ page: "0" }).success).toBe(
      false,
    );
    expect(documentListQuerySchema.safeParse({ pageSize: "201" }).success).toBe(
      false,
    );
    for (const state of ["NEEDS_REVIEW", "DELETED"]) {
      expect(documentListQuerySchema.safeParse({ state }).success, state).toBe(
        false,
      );
    }
  });

  it("names every kind of DOCUMENT_KINDS in the kind schema", () => {
    expect([...DOCUMENT_KIND_IDS].sort()).toEqual(
      Object.keys(DOCUMENT_KINDS).sort(),
    );
  });

  it("gives a list row exactly id, name, kind, byteSize, state and createdAt", () => {
    expect(Object.keys(documentListRowSchema.shape).sort()).toEqual([
      "byteSize",
      "createdAt",
      "id",
      "kind",
      "name",
      "state",
    ]);
  });
});
