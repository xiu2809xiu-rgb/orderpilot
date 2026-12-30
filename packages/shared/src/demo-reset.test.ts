import { describe, expect, it } from "vitest";
import { authOptionsSchema, ERROR_CODES, ERROR_HTTP_STATUS } from "./index.js";

describe("a demo that goes back to its sample data every night (#731)", () => {
  it("has a code of its own for a sign-in from before, a 401 after the plain one", () => {
    expect(ERROR_HTTP_STATUS.DEMO_RESET).toBe(401);
    // The web takes the first code declared for a status when an answer has
    // none of its own, and that must stay "sign in to continue".
    expect(ERROR_CODES.indexOf("DEMO_RESET")).toBeGreaterThan(
      ERROR_CODES.indexOf("UNAUTHENTICATED"),
    );
  });

  it("says when the last reset was, or nothing where there was none", () => {
    const options = { demoMode: true, demoRoles: [] };
    const demoResetAt = "2026-12-28T19:31:05.120Z";
    expect(authOptionsSchema.parse(options)).toEqual(options);
    expect(authOptionsSchema.parse({ ...options, demoResetAt })).toEqual({
      ...options,
      demoResetAt,
    });
    expect(
      authOptionsSchema.safeParse({ ...options, demoResetAt: "last night" })
        .success,
    ).toBe(false);
  });
});
