import type { ErrorCode } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { ApiError, ContractError, NetworkError } from "@/lib/api/errors";
import { createProblemOf, hasEnded, needsReload, problemOf } from "./problems";

const refused = (code: ErrorCode, status: number, path?: string) =>
  new ApiError(
    code,
    "words",
    status,
    "trace-1",
    path ? [{ path, message: "m" }] : [],
  );
const still = () => Promise.resolve("DRAFT" as const);

describe("why an action on a message failed", () => {
  it.each([
    ["send", refused("UPSTREAM_UNAVAILABLE", 503), "inbox"],
    ["save", refused("UPSTREAM_UNAVAILABLE", 503), "unknown"],
    ["send", refused("MAIL_DISABLED", 503), "disabled"],
    ["send", refused("DRAFT_CONTENT_REFUSED", 422), "content"],
    ["send", refused("VALIDATION_FAILED", 400, "recipient"), "recipient"],
    ["send", refused("VALIDATION_FAILED", 400, "body"), "unfinished"],
    ["send", refused("VALIDATION_FAILED", 400, "version"), "unknown"],
    ["send", refused("RATE_LIMITED", 429), "limited"],
    ["send", refused("FORBIDDEN", 403), "forbidden"],
    ["send", refused("NOT_FOUND", 404), "missing"],
    ["send", refused("INTERNAL_ERROR", 500), "unknown"],
    ["send", new NetworkError("gone", "trace-1"), "unknown"],
    ["send", new ContractError("odd", "trace-1"), "unknown"],
    // A proxy's page, not our envelope: it cannot say that nothing was sent.
    [
      "send",
      new ApiError("UPSTREAM_UNAVAILABLE", "x", 503, "trace-1", [], false),
      "unknown",
    ],
  ] as const)("%s: %s is %s", async (action, error, kind) => {
    const found = await problemOf(action, error, still);
    expect(found).toEqual({ action, kind, traceId: "trace-1" });
  });

  it("tells the two 409s apart by reading the message again", async () => {
    const conflict = refused("CONFLICT", 409);
    const kindWhen = async (status: "DRAFT" | "SENT" | "DISCARDED") =>
      (await problemOf("send", conflict, () => Promise.resolve(status))).kind;
    expect(await kindWhen("DRAFT")).toBe("moved");
    expect(await kindWhen("SENT")).toBe("sent");
    expect(await kindWhen("DISCARDED")).toBe("discarded");
    const unread = await problemOf("send", conflict, () =>
      Promise.reject(new Error("offline")),
    );
    expect(unread.kind).toBe("moved");
  });

  it("asks for a fresh read only where the card cannot be trusted", () => {
    expect(
      ["moved", "missing", "unknown"].map((k) => needsReload(k as never)),
    ).toEqual([true, true, true]);
    expect(needsReload("inbox")).toBe(false);
    expect(hasEnded("sent")).toBe(true);
    expect(hasEnded("moved")).toBe(false);
  });
});

describe("why a message could not be started", () => {
  it.each([
    ["ai", refused("CONFLICT", 409), "cap", false, false],
    ["ai", refused("CONFLICT", 409, "kind"), "open", false, false],
    ["ai", refused("FORBIDDEN", 403), "refused", false, true],
    ["blank", refused("FORBIDDEN", 403), "forbidden", false, false],
    ["ai", refused("NOT_FOUND", 404), "gone", false, false],
    ["ai", refused("DRAFT_CONTENT_REFUSED", 422), "content", true, true],
    ["ai", refused("RATE_LIMITED", 429), "limited", true, true],
    ["blank", refused("RATE_LIMITED", 429), "busy", true, false],
    ["ai", refused("UPSTREAM_UNAVAILABLE", 503), "provider", true, true],
    ["ai", new NetworkError("gone", "trace-1"), "unknown", true, true],
    ["ai", refused("INTERNAL_ERROR", 500), "other", true, true],
  ] as const)("%s: %s is %s", (mode, error, kind, retry, write) => {
    expect(createProblemOf(mode, error)).toEqual({
      kind,
      retry,
      write,
      traceId: "trace-1",
    });
  });
});
