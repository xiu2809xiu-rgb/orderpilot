import { describe, expect, it } from "vitest";
import {
  ERROR_CODES,
  ERROR_HTTP_STATUS,
  TWO_STEP_COOKIE_PATH,
  TWO_STEP_VERIFY_PATH,
  apiPath,
  twoStepDisableRequestSchema,
  twoStepCodeSchema,
  twoStepResetNoticeSchema,
  twoStepResetNoticeSeenRequestSchema,
  twoStepRoutes,
  twoStepStatusSchema,
  twoStepVerifyRequestSchema,
} from "./index.js";

const NEW_CODES = [
  "TWO_STEP_REQUIRED",
  "TWO_STEP_CHALLENGE_ENDED",
  "TWO_STEP_CODE_INVALID",
  "TWO_STEP_LOCKED",
  "TWO_STEP_SETUP_ENDED",
  "PASSWORD_INCORRECT",
] as const;

describe("two-step contract", () => {
  it("accepts six digits and refuses five or seven", () => {
    expect(twoStepCodeSchema.safeParse("012345").success).toBe(true);
    expect(twoStepCodeSchema.safeParse("12345").success).toBe(false);
    expect(twoStepCodeSchema.safeParse("1234567").success).toBe(false);
    expect(twoStepCodeSchema.safeParse("12345a").success).toBe(false);
    expect(twoStepCodeSchema.safeParse("123 456").success).toBe(false);
  });

  it("accepts exactly one of code and recovery code", () => {
    const recovery = "ABCDE-FGHJK-LMNPQ";
    expect(
      twoStepVerifyRequestSchema.safeParse({ code: "123456" }).success,
    ).toBe(true);
    expect(
      twoStepVerifyRequestSchema.safeParse({ recoveryCode: recovery }).success,
    ).toBe(true);
    expect(twoStepVerifyRequestSchema.safeParse({}).success).toBe(false);
    expect(
      twoStepVerifyRequestSchema.safeParse({
        code: "123456",
        recoveryCode: recovery,
      }).success,
    ).toBe(false);
    expect(
      twoStepDisableRequestSchema.safeParse({
        password: "x",
        code: "123456",
        recoveryCode: recovery,
      }).success,
    ).toBe(false);
    expect(
      twoStepDisableRequestSchema.safeParse({ recoveryCode: recovery }).success,
    ).toBe(true);
  });

  it("gives every new error code a status of 400 or more, appended after the old ones", () => {
    for (const code of NEW_CODES) {
      expect(ERROR_HTTP_STATUS[code]).toBeGreaterThanOrEqual(400);
    }
    expect(ERROR_HTTP_STATUS.TWO_STEP_REQUIRED).toBe(401);
    expect(ERROR_HTTP_STATUS.TWO_STEP_CODE_INVALID).toBe(422);
    expect(ERROR_HTTP_STATUS.TWO_STEP_LOCKED).toBe(429);
    // The web derives its status-to-code fallback from the order: the first
    // code declared for a status wins, so a new 401 must come after UNAUTHENTICATED.
    expect(ERROR_CODES.indexOf("TWO_STEP_REQUIRED")).toBeGreaterThan(
      ERROR_CODES.indexOf("UNAUTHENTICATED"),
    );
  });

  it("keeps the challenge cookie on the verify path only", () => {
    expect(twoStepRoutes.verify.path).toBe(TWO_STEP_VERIFY_PATH);
    expect(TWO_STEP_COOKIE_PATH).toBe(apiPath(TWO_STEP_VERIFY_PATH));
  });
});

describe("the reset notice in the two-step contract (#390)", () => {
  const notice = {
    id: "00000000-0000-7000-8000-000000000390",
    at: "2026-12-15T03:00:00.000Z",
    byOperator: false,
    byRole: "SYSTEM_ADMIN",
  };

  it("names when and the role, and has no field for who", () => {
    expect(Object.keys(twoStepResetNoticeSchema.shape).sort()).toEqual([
      "at",
      "byOperator",
      "byRole",
      "id",
    ]);
    expect(twoStepResetNoticeSchema.safeParse(notice).success).toBe(true);
    expect(
      twoStepResetNoticeSchema.safeParse({ ...notice, byRole: "ADMIN" })
        .success,
    ).toBe(false);
  });

  it("says an operator did it with no role (#649)", () => {
    const byOperator = { ...notice, byOperator: true, byRole: null };
    expect(twoStepResetNoticeSchema.safeParse(byOperator).success).toBe(true);
    expect(
      twoStepResetNoticeSchema.safeParse({ ...notice, byOperator: undefined })
        .success,
    ).toBe(false);
  });

  it("is part of every status, null when there is nothing to tell", () => {
    const status = {
      state: "off",
      hasPassword: true,
      demoSignInSkips: false,
      demoAdminBlocked: false,
      enabledAt: null,
      recoveryCodesLeft: null,
      lastLockedAt: null,
    };
    expect(twoStepStatusSchema.safeParse(status).success).toBe(false);
    expect(
      twoStepStatusSchema.safeParse({ ...status, resetNotice: null }).success,
    ).toBe(true);
    expect(
      twoStepStatusSchema.safeParse({ ...status, resetNotice: notice }).success,
    ).toBe(true);
  });

  it("marks a notice seen by its id, with the CSRF token", () => {
    expect(twoStepRoutes.resetNoticeSeen).toMatchObject({
      method: "POST",
      path: "/auth/two-step/reset-notice/seen",
      csrf: true,
    });
    expect(
      twoStepResetNoticeSeenRequestSchema.safeParse({ id: notice.id }).success,
    ).toBe(true);
    expect(
      twoStepResetNoticeSeenRequestSchema.safeParse({ id: "not-an-id" })
        .success,
    ).toBe(false);
    expect(twoStepResetNoticeSeenRequestSchema.safeParse({}).success).toBe(
      false,
    );
  });
});
