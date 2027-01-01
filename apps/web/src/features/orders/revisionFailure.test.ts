import { describe, expect, it } from "vitest";
import { ApiError, NetworkError } from "@/lib/api/errors";
import { revisionFailureOf } from "./revisionFailure";

const api = (
  status: number,
  code: ConstructorParameters<typeof ApiError>[0],
  details: { path: string; message: string }[] = [],
  fromEnvelope = true,
) =>
  new ApiError(
    code,
    "The server's words.",
    status,
    "trace-1",
    details,
    fromEnvelope,
  );

describe("sorting what a failed preview or confirmation proves", () => {
  it("lists the issues of a 400 that names fields, each with the line it is about", () => {
    expect(
      revisionFailureOf(
        api(400, "VALIDATION_FAILED", [
          { path: "lines.0.itemNo", message: "No item has this number." },
          { path: "lines.11.quantity", message: "Too large." },
          // About all lines, or about none.
          { path: "lines", message: "The total is too large." },
          { path: "shipmentDate", message: "Before the order date." },
        ]),
      ),
    ).toEqual({
      kind: "fields",
      message: "The server's words.",
      issues: [
        { line: 1, message: "No item has this number." },
        { line: 12, message: "Too large." },
        { line: null, message: "The total is too large." },
        { line: null, message: "Before the order date." },
      ],
      traceId: "trace-1",
    });
  });

  it("reads the number the order is at now from a 409 with currentPoVersionNo", () => {
    expect(
      revisionFailureOf(
        api(409, "CONFLICT", [{ path: "currentPoVersionNo", message: "3" }]),
      ),
    ).toMatchObject({ kind: "stale", current: 3 });
    expect(
      revisionFailureOf(
        api(409, "CONFLICT", [{ path: "currentPoVersionNo", message: "x" }]),
      ),
    ).toMatchObject({ kind: "stale", current: null });
  });

  it("calls a 409 with a state closed", () => {
    expect(
      revisionFailureOf(
        api(409, "CONFLICT", [{ path: "captureState", message: "void" }]),
      ),
    ).toMatchObject({ kind: "closed" });
  });

  it("calls any other 409 refused: the team that takes the order next said no", () => {
    expect(revisionFailureOf(api(409, "CONFLICT"))).toMatchObject({
      kind: "refused",
    });
  });

  it("calls any other answer in the envelope failed, whatever its status", () => {
    for (const error of [
      api(400, "VALIDATION_FAILED"),
      api(403, "FORBIDDEN"),
      api(404, "NOT_FOUND"),
    ]) {
      expect(revisionFailureOf(error)).toMatchObject({
        kind: "failed",
        message: "The server's words.",
      });
    }
  });

  it("calls a 5xx, a page that is not ours and a dead network unknown", () => {
    expect(revisionFailureOf(api(500, "INTERNAL_ERROR"))).toEqual({
      kind: "unknown",
      traceId: "trace-1",
    });
    expect(revisionFailureOf(api(409, "CONFLICT", [], false))).toMatchObject({
      kind: "unknown",
    });
    expect(revisionFailureOf(new NetworkError("offline", "trace-2"))).toEqual({
      kind: "unknown",
      traceId: "trace-2",
    });
    expect(revisionFailureOf(new Error("boom"))).toEqual({ kind: "unknown" });
  });
});
