import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AccountNoticeRepository } from "../../src/modules/governance/account-notice.repository.js";
import { TwoStepRepository } from "../../src/two-step/two-step.repository.js";
import {
  API,
  auditEvents,
  call,
  demoSignIn,
  emailForRole,
  passwordSignIn,
} from "../support/auth.js";
import { resetTestData } from "../support/reset.js";
import { createTestApp, type TestApp } from "../support/test-app.js";
import { enableTwoStep } from "../support/two-step.js";

/** A notice store that is down: the reset must not go ahead without it. */
const failing = {
  recordTwoStepReset: () =>
    Promise.reject(new Error("The notice store is down")),
} satisfies Partial<AccountNoticeRepository>;

/**
 * ADR 0068 lets the reset outside a demo stack only because the person is
 * told, so the notice is written in the reset's own transaction (#390): if it
 * cannot be written, nothing of the reset is kept.
 */
describe("a reset whose notice cannot be written", () => {
  let t: TestApp;

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp({}, [], (b) =>
      b.overrideProvider(AccountNoticeRepository).useValue(failing),
    );
  });
  afterAll(async () => {
    await t.close();
  });

  it("keeps the person's two-step, their sessions and the audit trail as they were", async () => {
    const email = await emailForRole("LOGISTICS");
    const person = await passwordSignIn(t, email);
    const id = person.session.user.id;
    await enableTwoStep(t, email);
    const admin = await demoSignIn(t, "SYSTEM_ADMIN");
    const resets = async () =>
      (await auditEvents(t)).filter((e) => e.action === "user.two-step-reset")
        .length;
    const before = await resets();

    const res = await call(
      t,
      admin,
      "post",
      `${API}/users/${id}/two-step/reset`,
      {
        csrf: true,
      },
    );

    expect(res.status).toBe(500);
    expect(await t.app.get(TwoStepRepository).stateOf(id)).toMatchObject({
      status: "ACTIVE",
    });
    expect((await call(t, person, "get", `${API}/auth/me`)).status).toBe(200);
    expect(await resets()).toBe(before);
  });
});
