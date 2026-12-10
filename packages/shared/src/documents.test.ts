import { describe, expect, it } from "vitest";
import {
  DOCUMENT_LIMITS,
  DOCUMENT_REFUSALS,
  DOCUMENT_STATUSES,
  DOCUMENT_UNFINISHED_STATUSES,
  documentPath,
  documentRoutes,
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

  it("call exactly the five working statuses unfinished", () => {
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
      "createdAt",
      "duplicate",
      "fingerprint",
      "id",
      "name",
      "status",
    ]);
  });

  it("builds the path of one document", () => {
    expect(documentPath("abc")).toBe("/api/v1/documents/abc");
  });
});
