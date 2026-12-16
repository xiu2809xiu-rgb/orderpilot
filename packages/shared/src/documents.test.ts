import { describe, expect, it } from "vitest";
import {
  DOCUMENT_FAILED_REASONS,
  DOCUMENT_LIMITS,
  DOCUMENT_REASON_CODES,
  DOCUMENT_REFUSALS,
  DOCUMENT_REFUSED_REASONS,
  DOCUMENT_RETRIES_MAX,
  DOCUMENT_UNSUPPORTED_REASONS,
  DOCUMENT_STATUSES,
  DOCUMENT_UNFINISHED_STATUSES,
  DOCUMENT_FILE_MEDIA_TYPE,
  DOCUMENT_HIDDEN_REASONS,
  DOCUMENT_KINDS,
  documentKindOf,
  documentFilePath,
  documentPath,
  documentRoutes,
  documentSegmentSchema,
  documentUploadSchema,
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

  it("call exactly the five working statuses unfinished, and READ, UNSUPPORTED, REFUSED and FAILED finished", () => {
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
    ] as const) {
      expect(isUnfinishedDocument(finished), finished).toBe(false);
    }
    expect(isUnfinishedDocument("CONFIRMED")).toBe(false);
    expect(isUnfinishedDocument("FAILED")).toBe(false);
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
        DOCUMENT_FAILED_REASONS.length,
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
      "counts",
      "createdAt",
      "duplicate",
      "fingerprint",
      "id",
      "name",
      "objectDeleted",
      "reasonCode",
      "status",
      "steps",
      "traceId",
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
