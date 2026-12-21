import { DOCUMENT_STATUSES, type DocumentStatus } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import {
  DocumentErasure,
  ERASABLE_STATUSES,
  isLive,
} from "./document-erasure.js";
import { canMove, sourcesOf } from "./document-lifecycle.js";

describe("DocumentErasure", () => {
  const erasure = new DocumentErasure();

  it("erases every status where a job may be running, and every status that has stopped, except the confirmed one", () => {
    for (const status of [
      "UPLOADED",
      "READING",
      "READ",
      "CLASSIFYING",
      "EXTRACTING",
      "NEEDS_REVIEW",
      "FAILED",
      "REFUSED",
      "BLOCKED_BY_POLICY",
      "UNSUPPORTED",
    ] as const) {
      expect(erasure.judge(status), status).toBe("erase");
    }
  });

  it("refuses a confirmed document until it is reopened", () => {
    expect(erasure.judge("CONFIRMED")).toBe("confirmed");
    expect(ERASABLE_STATUSES).not.toContain("CONFIRMED");
  });

  it("answers a second delete as the first, and never erases a tombstone again", () => {
    expect(erasure.judge("DELETED")).toBe("already");
    expect(ERASABLE_STATUSES).not.toContain("DELETED");
  });

  it("places every status of DOCUMENT_STATUSES, so a new status has to be decided", () => {
    const placed: DocumentStatus[] = DOCUMENT_STATUSES.filter((status) =>
      ["erase", "confirmed", "already"].includes(erasure.judge(status)),
    );
    expect(placed).toEqual([...DOCUMENT_STATUSES]);
  });

  it("is a status nothing else moves to or from: no move of the lifecycle reaches or leaves a tombstone", () => {
    expect(sourcesOf("DELETED")).toEqual([]);
    for (const to of DOCUMENT_STATUSES) {
      expect(canMove("DELETED", to), `DELETED to ${to}`).toBe(false);
    }
  });

  it("calls only a tombstone not live", () => {
    expect(isLive({ status: "DELETED" })).toBe(false);
    for (const status of DOCUMENT_STATUSES.filter((s) => s !== "DELETED")) {
      expect(isLive({ status }), status).toBe(true);
    }
  });
});
