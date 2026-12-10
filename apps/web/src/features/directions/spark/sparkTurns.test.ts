import { describe, expect, it } from "vitest";
import { ApiError, NetworkError } from "@/lib/api/errors";
import { problemOf, turnsOf } from "./sparkTurns";
import { message } from "./sparkTestKit";

describe("what a failed call means", () => {
  const api = (status: number, retryAfter: number | null = null) =>
    new ApiError(
      "INTERNAL_ERROR",
      "x",
      status,
      "trace-1",
      [],
      true,
      retryAfter,
    );

  it("keeps the trace id, and reads 403, 429 and 409 by their status", () => {
    expect(problemOf(api(403))).toMatchObject({
      kind: "denied",
      traceId: "trace-1",
    });
    expect(problemOf(api(429, 9))).toMatchObject({
      kind: "limited",
      retryAfterSeconds: 9,
    });
    expect(problemOf(api(409))).toMatchObject({ kind: "busy" });
  });

  it("is a general error for a server error, a network error and anything else", () => {
    expect(problemOf(api(500))).toMatchObject({
      kind: "error",
      traceId: "trace-1",
    });
    expect(problemOf(new NetworkError("down", "trace-2"))).toMatchObject({
      kind: "error",
      traceId: "trace-2",
    });
    expect(problemOf(new Error("odd"))).toMatchObject({
      kind: "error",
      traceId: null,
    });
  });
});

describe("a stored conversation as turns", () => {
  it("pairs each question with its answer, and none is written in", () => {
    const turns = turnsOf(
      [
        message({ seq: 1, role: "USER", text: "Q1", provider: null }),
        message({ seq: 2, text: "A1" }),
        message({ seq: 3, role: "USER", text: "Q2", provider: null }),
        message({
          seq: 4,
          status: "FAILED",
          errorCode: "timeout",
          provider: null,
        }),
        message({ seq: 5, role: "USER", text: "Q3", provider: null }),
      ],
      10,
    );
    expect(
      turns.map((turn) => [turn.id, turn.question, turn.phase, turn.fresh]),
    ).toEqual([
      [10, "Q1", "answered", false],
      [11, "Q2", "failed", false],
      [12, "Q3", "unanswered", false],
    ]);
    expect(turns[0]?.answer?.text).toBe("A1");
  });

  it("reads a stopped answer as stopped", () => {
    const [turn] = turnsOf(
      [
        message({ seq: 1, role: "USER", text: "Q", provider: null }),
        message({ seq: 2, status: "STOPPED" }),
      ],
      1,
    );
    expect(turn?.phase).toBe("stopped");
  });
});
