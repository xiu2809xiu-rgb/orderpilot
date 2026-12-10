import { DOCUMENT_RETRIES_MAX, DOCUMENT_STATUSES } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import {
  canMove,
  canRetry,
  jobIdOf,
  sourcesOf,
  stepsOf,
  type LifecycleFacts,
} from "./document-lifecycle.js";

const at = new Date("2026-12-11T01:00:00.000Z");
const facts = (over: Partial<LifecycleFacts> = {}): LifecycleFacts => ({
  status: "UPLOADED",
  retryCount: 0,
  createdAt: at,
  readStartedAt: null,
  readFinishedAt: null,
  ...over,
});

describe("the moves between statuses", () => {
  it("lets a read start only from UPLOADED, or again from READING for a job delivered twice", () => {
    expect(canMove("UPLOADED", "READING")).toBe(true);
    expect(canMove("READING", "READING")).toBe(true);
    for (const from of DOCUMENT_STATUSES) {
      if (from === "UPLOADED" || from === "READING") continue;
      expect(canMove(from, "READING"), from).toBe(false);
    }
  });

  it("ends a read only from READING, and sends a file nobody stated synthetic from UPLOADED straight to UNSUPPORTED", () => {
    for (const to of ["READ", "REFUSED", "FAILED"] as const) {
      expect(sourcesOf(to), to).toEqual(["READING"]);
    }
    expect(canMove("UPLOADED", "UNSUPPORTED")).toBe(true);
    expect(canMove("READING", "UNSUPPORTED")).toBe(true);
    expect(canMove("UPLOADED", "READ")).toBe(false);
  });

  it("starts a new run only from FAILED", () => {
    expect(sourcesOf("UPLOADED")).toEqual(["FAILED"]);
    expect(canMove("READ", "UPLOADED")).toBe(false);
    expect(canMove("REFUSED", "UPLOADED")).toBe(false);
    expect(canMove("UNSUPPORTED", "UPLOADED")).toBe(false);
  });

  it("moves nowhere to a status this step never writes", () => {
    for (const to of [
      "CLASSIFYING",
      "EXTRACTING",
      "NEEDS_REVIEW",
      "CONFIRMED",
    ] as const) {
      expect(sourcesOf(to), to).toEqual([]);
    }
  });
});

describe("the id of a job", () => {
  it("carries the run number, so a new run is a new id", () => {
    expect(jobIdOf("0198f2c8-0000-7000-8000-000000000001", 1)).toBe(
      "0198f2c8-0000-7000-8000-000000000001-r1",
    );
    expect(jobIdOf("a", 1)).not.toBe(jobIdOf("a", 2));
  });

  it("holds no colon, which BullMQ reserves", () => {
    expect(jobIdOf("a", 12)).not.toContain(":");
  });
});

describe("retrying a failed document", () => {
  it("is offered only for FAILED, and until the retries are used", () => {
    expect(canRetry(facts({ status: "FAILED" }))).toBe(true);
    expect(
      canRetry(
        facts({ status: "FAILED", retryCount: DOCUMENT_RETRIES_MAX - 1 }),
      ),
    ).toBe(true);
    expect(
      canRetry(facts({ status: "FAILED", retryCount: DOCUMENT_RETRIES_MAX })),
    ).toBe(false);
    for (const status of [
      "UPLOADED",
      "READING",
      "READ",
      "REFUSED",
      "UNSUPPORTED",
    ] as const) {
      expect(canRetry(facts({ status })), status).toBe(false);
    }
  });
});

describe("the steps of a document", () => {
  const started = new Date("2026-12-11T01:00:05.000Z");
  const finished = new Date("2026-12-11T01:00:06.000Z");

  it("says stored is done and read waits, for a document that was just stored", () => {
    expect(stepsOf(facts())).toEqual([
      {
        key: "stored",
        state: "done",
        startedAt: at.toISOString(),
        finishedAt: at.toISOString(),
      },
      { key: "read", state: "waiting", startedAt: null, finishedAt: null },
    ]);
  });

  it("says read is active while it runs, with the time it started", () => {
    expect(
      stepsOf(facts({ status: "READING", readStartedAt: started }))[1],
    ).toEqual({
      key: "read",
      state: "active",
      startedAt: started.toISOString(),
      finishedAt: null,
    });
  });

  it("says read is done with both times once the text is read", () => {
    expect(
      stepsOf(
        facts({
          status: "READ",
          readStartedAt: started,
          readFinishedAt: finished,
        }),
      )[1],
    ).toEqual({
      key: "read",
      state: "done",
      startedAt: started.toISOString(),
      finishedAt: finished.toISOString(),
    });
  });

  it.each(["UNSUPPORTED", "REFUSED", "FAILED"] as const)(
    "says read stopped for %s",
    (status) => {
      expect(stepsOf(facts({ status }))[1]?.state).toBe("stopped");
    },
  );

  it("says read is done for a document that went past it", () => {
    expect(stepsOf(facts({ status: "CLASSIFYING" }))[1]?.state).toBe("done");
  });
});
