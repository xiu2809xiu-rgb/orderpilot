import {
  DOCUMENT_RETRIES_MAX,
  DOCUMENT_STATUSES,
  type DocumentStatus,
  type DocumentStep,
} from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import {
  EXTRACTING_GRACE_MS,
  canMove,
  canRetry,
  fieldsJobIdOf,
  fieldsRunLimitMs,
  jobIdOf,
  sourcesOf,
  visionJobIdOf,
  visionRunLimitMs,
  stepsOf,
  type LifecycleFacts,
} from "./document-lifecycle.js";

const at = new Date("2026-12-11T01:00:00.000Z");
const COUNTS = { pages: 1, segments: 2, characters: 30, hidden: 0 };
const facts = (over: Partial<LifecycleFacts> = {}): LifecycleFacts => ({
  status: "UPLOADED",
  retryCount: 0,
  createdAt: at,
  readStartedAt: null,
  readFinishedAt: null,
  fieldsStartedAt: null,
  fieldsFinishedAt: null,
  counts: null,
  classifiedAt: null,
  extracted: false,
  ...over,
});

/** Every move there is, as the brief of the fields step and the reading step write them. */
const MOVES: readonly (readonly [DocumentStatus, DocumentStatus])[] = [
  ["UPLOADED", "READING"],
  ["READING", "READING"],
  ["UPLOADED", "UNSUPPORTED"],
  ["READING", "UNSUPPORTED"],
  ["READING", "REFUSED"],
  ["READING", "FAILED"],
  ["FAILED", "UPLOADED"],
  ["READING", "EXTRACTING"],
  ["EXTRACTING", "NEEDS_REVIEW"],
  ["EXTRACTING", "UNSUPPORTED"],
  ["READING", "BLOCKED_BY_POLICY"],
  ["EXTRACTING", "BLOCKED_BY_POLICY"],
  ["EXTRACTING", "FAILED"],
  ["FAILED", "EXTRACTING"],
  // A person's decision that a document is a customer PO, for one whose fields were never read (A-1).
  ["NEEDS_REVIEW", "EXTRACTING"],
  // A person's decisions (step 6): confirm the document, and reopen it.
  ["NEEDS_REVIEW", "CONFIRMED"],
  ["CONFIRMED", "NEEDS_REVIEW"],
];

describe("the moves between statuses", () => {
  it("allows every move of the table and no other", () => {
    for (const from of DOCUMENT_STATUSES) {
      for (const to of DOCUMENT_STATUSES) {
        const listed = MOVES.some(([f, t]) => f === from && t === to);
        expect(canMove(from, to), `${from} to ${to}`).toBe(listed);
      }
    }
  });

  it("lets a read start only from UPLOADED, or again from READING for a job delivered twice", () => {
    expect(canMove("UPLOADED", "READING")).toBe(true);
    expect(canMove("READING", "READING")).toBe(true);
    for (const from of DOCUMENT_STATUSES) {
      if (from === "UPLOADED" || from === "READING") continue;
      expect(canMove(from, "READING"), from).toBe(false);
    }
  });

  it("passes READ over: nothing moves to it, so a document never rests outside the unique index", () => {
    expect(sourcesOf("READ")).toEqual([]);
    expect(canMove("READING", "READ")).toBe(false);
    expect(canMove("READING", "EXTRACTING")).toBe(true);
  });

  it("sends a file nobody stated synthetic from UPLOADED straight to UNSUPPORTED", () => {
    expect(canMove("UPLOADED", "UNSUPPORTED")).toBe(true);
    expect(canMove("UPLOADED", "EXTRACTING")).toBe(false);
  });

  it("starts a new run only from FAILED, to UPLOADED or to EXTRACTING", () => {
    expect(sourcesOf("UPLOADED")).toEqual(["FAILED"]);
    expect(canMove("FAILED", "EXTRACTING")).toBe(true);
    for (const from of [
      "READ",
      "REFUSED",
      "UNSUPPORTED",
      "BLOCKED_BY_POLICY",
    ] as const) {
      expect(canMove(from, "UPLOADED"), from).toBe(false);
      expect(canMove(from, "EXTRACTING"), from).toBe(false);
    }
    expect(canMove("NEEDS_REVIEW", "UPLOADED")).toBe(false);
    expect(sourcesOf("EXTRACTING")).toEqual([
      "READING",
      "FAILED",
      "NEEDS_REVIEW",
    ]);
  });

  it("ends the fields only from EXTRACTING", () => {
    // READING too: the vision job sends a picture, and the data rule can refuse it (ADR 0085).
    expect(sourcesOf("BLOCKED_BY_POLICY")).toEqual(["READING", "EXTRACTING"]);
    expect(canMove("READING", "NEEDS_REVIEW")).toBe(false);
    expect(canMove("EXTRACTING", "NEEDS_REVIEW")).toBe(true);
  });

  it("lets a person confirm only a document that needs review, and reopen only a confirmed one", () => {
    expect(sourcesOf("CONFIRMED")).toEqual(["NEEDS_REVIEW"]);
    expect(sourcesOf("NEEDS_REVIEW")).toEqual(["EXTRACTING", "CONFIRMED"]);
    // Nothing reaches CONFIRMED any other way: a failed or unfinished document is never confirmed.
    for (const from of DOCUMENT_STATUSES) {
      if (from === "NEEDS_REVIEW") continue;
      expect(canMove(from, "CONFIRMED"), from).toBe(false);
    }
    // A confirmed document goes nowhere else: no reading again, no failing.
    for (const to of DOCUMENT_STATUSES) {
      if (to === "NEEDS_REVIEW") continue;
      expect(canMove("CONFIRMED", to), to).toBe(false);
    }
  });

  it("moves nowhere to a status nothing writes yet", () => {
    expect(sourcesOf("CLASSIFYING")).toEqual([]);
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
    expect(fieldsJobIdOf("a", 12)).not.toContain(":");
  });

  it("gives the fields job of a run an id of its own, with an f where the read job has an r", () => {
    expect(fieldsJobIdOf("0198f2c8-0000-7000-8000-000000000001", 2)).toBe(
      "0198f2c8-0000-7000-8000-000000000001-f2",
    );
    expect(fieldsJobIdOf("a", 1)).not.toBe(jobIdOf("a", 1));
  });
});

describe("the limit of a claimed fields run", () => {
  const settings = { timeoutMs: 60_000, maxAttempts: 3 };

  it("is the calls times the attempts times (the attempts times the timeout, plus 30 seconds), plus two minutes", () => {
    expect(fieldsRunLimitMs(settings)).toBe(
      2 * 3 * (3 * 60_000 + 30_000) + 120_000,
    );
  });

  it("counts the two calls of a run, the type and the fields, and one call when asked", () => {
    expect(fieldsRunLimitMs(settings, 2)).toBe(fieldsRunLimitMs(settings));
    expect(fieldsRunLimitMs(settings, 1)).toBe(
      3 * (3 * 60_000 + 30_000) + 120_000,
    );
  });

  it("grows with the timeout, so a slower model is never failed under its own limit", () => {
    const longer = fieldsRunLimitMs({ ...settings, timeoutMs: 120_000 });
    expect(longer).toBeGreaterThan(fieldsRunLimitMs(settings));
    expect(longer).toBe(2 * 3 * (3 * 120_000 + 30_000) + 120_000);
  });

  it("grows with the attempts", () => {
    expect(fieldsRunLimitMs({ ...settings, maxAttempts: 4 })).toBeGreaterThan(
      fieldsRunLimitMs(settings),
    );
  });

  it("is never under ten minutes", () => {
    expect(fieldsRunLimitMs({ timeoutMs: 1_000, maxAttempts: 1 })).toBe(
      600_000,
    );
  });

  it("leaves an unclaimed row two minutes before it gets a new job", () => {
    expect(EXTRACTING_GRACE_MS).toBe(120_000);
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
      "EXTRACTING",
      "NEEDS_REVIEW",
      "REFUSED",
      "UNSUPPORTED",
      "BLOCKED_BY_POLICY",
    ] as const) {
      expect(canRetry(facts({ status })), status).toBe(false);
    }
  });
});

describe("the steps of a document", () => {
  const started = new Date("2026-12-11T01:00:05.000Z");
  const finished = new Date("2026-12-11T01:00:06.000Z");
  const fieldsStarted = new Date("2026-12-11T01:00:07.000Z");
  const fieldsFinished = new Date("2026-12-11T01:00:09.000Z");
  const typedAt = new Date("2026-12-11T01:00:07.000Z");
  const stateOf = (list: DocumentStep[]) =>
    list.map((step) => `${step.key}:${step.state}`);

  // The rows of the table in the design (2.6): the status, whether pages are
  // stored, whether a type is stored, whether fields are stored.
  it.each<[DocumentStatus, boolean, boolean, boolean, string[]]>([
    [
      "UPLOADED",
      false,
      false,
      false,
      ["stored:done", "read:waiting", "type:waiting", "fields:waiting"],
    ],
    [
      "READING",
      false,
      false,
      false,
      ["stored:done", "read:active", "type:waiting", "fields:waiting"],
    ],
    ["READ", true, false, false, ["stored:done", "read:done"]],
    [
      "EXTRACTING",
      true,
      false,
      false,
      ["stored:done", "read:done", "type:active", "fields:waiting"],
    ],
    [
      "EXTRACTING",
      true,
      true,
      false,
      ["stored:done", "read:done", "type:done", "fields:active"],
    ],
    [
      "NEEDS_REVIEW",
      true,
      true,
      true,
      ["stored:done", "read:done", "type:done", "fields:done"],
    ],
    [
      "CONFIRMED",
      true,
      true,
      true,
      ["stored:done", "read:done", "type:done", "fields:done"],
    ],
    [
      "NEEDS_REVIEW",
      true,
      true,
      false,
      ["stored:done", "read:done", "type:done"],
    ],
    ["CONFIRMED", true, true, false, ["stored:done", "read:done", "type:done"]],
    // Read before the type step: as it was.
    [
      "NEEDS_REVIEW",
      true,
      false,
      true,
      ["stored:done", "read:done", "fields:done"],
    ],
    ["REFUSED", false, false, false, ["stored:done", "read:stopped"]],
    [
      "UNSUPPORTED",
      false,
      false,
      false,
      ["stored:done", "read:stopped", "type:waiting", "fields:waiting"],
    ],
    [
      "FAILED",
      false,
      false,
      false,
      ["stored:done", "read:stopped", "type:waiting", "fields:waiting"],
    ],
    [
      "UNSUPPORTED",
      true,
      false,
      false,
      ["stored:done", "read:done", "type:stopped", "fields:waiting"],
    ],
    [
      "FAILED",
      true,
      false,
      false,
      ["stored:done", "read:done", "type:stopped", "fields:waiting"],
    ],
    [
      "BLOCKED_BY_POLICY",
      true,
      false,
      false,
      ["stored:done", "read:done", "type:stopped", "fields:waiting"],
    ],
    [
      "FAILED",
      true,
      true,
      false,
      ["stored:done", "read:done", "type:done", "fields:stopped"],
    ],
    [
      "UNSUPPORTED",
      true,
      true,
      false,
      ["stored:done", "read:done", "type:done", "fields:stopped"],
    ],
  ])(
    "lists %s (pages stored: %s, type stored: %s, fields stored: %s) as %j",
    (status, pages, typed, extracted, expected) => {
      expect(
        stateOf(
          stepsOf(
            facts({
              status,
              counts: pages ? COUNTS : null,
              classifiedAt: typed ? at : null,
              extracted,
            }),
          ),
        ),
      ).toEqual(expected);
    },
  );

  it("says stored is done and read waits, for a document that was just stored", () => {
    expect(stepsOf(facts())).toEqual([
      {
        key: "stored",
        state: "done",
        startedAt: at.toISOString(),
        finishedAt: at.toISOString(),
      },
      { key: "read", state: "waiting", startedAt: null, finishedAt: null },
      { key: "type", state: "waiting", startedAt: null, finishedAt: null },
      { key: "fields", state: "waiting", startedAt: null, finishedAt: null },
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

  it("gives each step its own times: the fields never take the read's", () => {
    const steps = stepsOf(
      facts({
        status: "NEEDS_REVIEW",
        counts: COUNTS,
        readStartedAt: started,
        readFinishedAt: finished,
        fieldsStartedAt: fieldsStarted,
        fieldsFinishedAt: fieldsFinished,
        classifiedAt: typedAt,
        extracted: true,
      }),
    );
    expect(steps[1]).toEqual({
      key: "read",
      state: "done",
      startedAt: started.toISOString(),
      finishedAt: finished.toISOString(),
    });
    // The type has the time it was stored and no start: where the call began inside the run is not kept.
    expect(steps[2]).toEqual({
      key: "type",
      state: "done",
      startedAt: null,
      finishedAt: typedAt.toISOString(),
    });
    expect(steps[3]).toEqual({
      key: "fields",
      state: "done",
      startedAt: fieldsStarted.toISOString(),
      finishedAt: fieldsFinished.toISOString(),
    });
  });

  it("says the fields are active while they run, with the time they started", () => {
    expect(
      stepsOf(
        facts({
          status: "EXTRACTING",
          counts: COUNTS,
          fieldsStartedAt: fieldsStarted,
          classifiedAt: typedAt,
        }),
      )[3],
    ).toEqual({
      key: "fields",
      state: "active",
      startedAt: fieldsStarted.toISOString(),
      finishedAt: null,
    });
  });
});

describe("the vision job (ADR 0085)", () => {
  it("has a job id of its own, with the run number in it", () => {
    const id = "0198a3c2-4b1e-7c4a-9f10-2d3e4f5a6b7c";
    expect(visionJobIdOf(id, 3)).toBe(`${id}-v3`);
    expect(visionJobIdOf(id, 3)).not.toBe(jobIdOf(id, 3));
    expect(visionJobIdOf(id, 3)).not.toBe(fieldsJobIdOf(id, 3));
    expect(visionJobIdOf(id, 3)).not.toContain(":");
  });

  it("allows each page the rounds of asking again, twice, and two minutes beyond", () => {
    const settings = { timeoutMs: 60_000, maxAttempts: 3 };
    const oneRound = 3 * 60_000 + 30_000;
    expect(visionRunLimitMs(settings, 1)).toBe(2 * 3 * oneRound + 120_000);
    expect(visionRunLimitMs(settings, 6)).toBe(6 * 2 * 3 * oneRound + 120_000);
  });

  it("grows with a longer timeout, so a slow model is never failed under its own limit", () => {
    const settings = { timeoutMs: 60_000, maxAttempts: 3 };
    expect(
      visionRunLimitMs({ ...settings, timeoutMs: 120_000 }, 2),
    ).toBeGreaterThan(visionRunLimitMs(settings, 2));
  });
});
