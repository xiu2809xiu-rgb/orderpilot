import { DOCUMENT_STATUSES, type DocumentStatus } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { DocumentFileGate } from "./document-file-gate.js";

const COUNTS = { pages: 1, segments: 2, characters: 30, hidden: 0 };

/** Every status, placed: a new status fails this table until someone decides it. */
const SERVED: Record<DocumentStatus, boolean> = {
  UPLOADED: false,
  READING: false,
  READ: true,
  CLASSIFYING: true,
  EXTRACTING: true,
  NEEDS_REVIEW: true,
  CONFIRMED: true,
  FAILED: true,
  REFUSED: false,
  BLOCKED_BY_POLICY: false,
  UNSUPPORTED: true,
  DELETED: false,
};

describe("DocumentFileGate", () => {
  const gate = new DocumentFileGate();

  it("places every status of DOCUMENT_STATUSES", () => {
    expect(Object.keys(SERVED).sort()).toEqual([...DOCUMENT_STATUSES].sort());
  });

  it.each(DOCUMENT_STATUSES.map((status) => [status, SERVED[status]] as const))(
    "serves a document in %s: %s",
    (status, served) => {
      expect(
        gate.canServe({ status, counts: COUNTS, objectDeletedAt: null }),
      ).toBe(served);
    },
  );

  it("never serves a document with no counts, even one in a served status", () => {
    for (const status of ["READ", "UNSUPPORTED", "FAILED"] as const) {
      expect(
        gate.canServe({ status, counts: null, objectDeletedAt: null }),
        status,
      ).toBe(false);
    }
  });

  it("serves the pages of a document whose fields could not be read, and not a blocked one", () => {
    const served = (status: DocumentStatus) =>
      gate.canServe({ status, counts: COUNTS, objectDeletedAt: null });
    expect(served("UNSUPPORTED")).toBe(true);
    expect(served("FAILED")).toBe(true);
    expect(served("BLOCKED_BY_POLICY")).toBe(false);
    expect(served("REFUSED")).toBe(false);
  });

  it("never serves a document whose stored copy was deleted", () => {
    expect(
      gate.canServe({
        status: "READ",
        counts: COUNTS,
        objectDeletedAt: new Date("2026-12-01T00:00:00Z"),
      }),
    ).toBe(false);
  });
});
