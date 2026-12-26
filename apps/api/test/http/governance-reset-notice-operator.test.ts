import {
  twoStepStatusResponseSchema,
  type TwoStepStatus,
} from "@orderpilot/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AuditService } from "../../src/audit/audit.service.js";
import { Database } from "../../src/database/database.js";
import { AccountNoticeRepository } from "../../src/modules/governance/account-notice.repository.js";
import { RefreshTokenRepository } from "../../src/sessions/refresh-token.repository.js";
import { TwoStepRepository } from "../../src/two-step/two-step.repository.js";
import { TwoStepOperatorReset } from "../../src/users/operator/two-step-reset.service.js";
import { UserRepository } from "../../src/users/user.repository.js";
import {
  API,
  call,
  emailForRole,
  passwordSignIn,
  type Browser,
} from "../support/auth.js";
import { resetTestData } from "../support/reset.js";
import { createTestApp, type TestApp } from "../support/test-app.js";
import { FIXED_NOW, clearTwoStep, enableTwoStep } from "../support/two-step.js";

const STATUS = `${API}/auth/two-step`;
const SEEN = `${API}/auth/two-step/reset-notice/seen`;
const ONE_ACTOR = "AccountNotice_one_actor_check";

/**
 * The notice to a person whose two-step the operator script turned off (#649).
 * The route's own notice is pinned in governance-reset-notice.test.ts.
 */
describe("the notice after the operator script resets a two-step", () => {
  let t: TestApp;
  let personEmail: string;
  let personId: string;

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp();
    personEmail = await emailForRole("LOGISTICS");
    personId = (await passwordSignIn(t, personEmail)).session.user.id;
  });
  afterAll(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await clearTwoStep(t, personEmail);
    await t.app.get(Database).client.accountNotice.deleteMany();
  });

  const scriptWith = (
    notices: Pick<AccountNoticeRepository, "recordTwoStepResetByOperator">,
  ) =>
    new TwoStepOperatorReset(
      t.app.get(UserRepository),
      t.app.get(TwoStepRepository),
      t.app.get(RefreshTokenRepository),
      t.app.get(AuditService),
      t.app.get(Database),
      notices as AccountNoticeRepository,
    );
  const script = () => scriptWith(t.app.get(AccountNoticeRepository));
  const statusOf = async (browser: Browser): Promise<TwoStepStatus> => {
    const res = await call(t, browser, "get", STATUS);
    expect(res.status).toBe(200);
    return twoStepStatusResponseSchema.parse(res.body).data;
  };
  const notices = () => t.app.get(Database).client.accountNotice.findMany();
  const stateOf = () => t.app.get(TwoStepRepository).stateOf(personId);

  it("answers the notice with byOperator true and no role, and Got it marks it seen", async () => {
    await enableTwoStep(t, personEmail);

    const result = await script().run(personEmail);

    expect(result).toMatchObject({ found: "active" });
    const person = await passwordSignIn(t, personEmail);
    const status = await statusOf(person);
    expect(status.state).toBe("off");
    const [stored] = await notices();
    expect(status.resetNotice).toEqual({
      id: stored?.id,
      at: stored?.createdAt.toISOString(),
      byOperator: true,
      byRole: null,
    });

    const seen = await call(t, person, "post", SEEN, {
      csrf: true,
      body: { id: status.resetNotice?.id },
    });
    expect(seen.status).toBe(200);
    expect(
      twoStepStatusResponseSchema.parse(seen.body).data.resetNotice,
    ).toBeNull();
    expect((await notices())[0]?.seenAt).not.toBeNull();
    expect((await statusOf(person)).resetNotice).toBeNull();
  });

  it("writes no notice for a pending setup or for nothing on", async () => {
    await t.app
      .get(TwoStepRepository)
      .startSetup(personId, "pending", FIXED_NOW);
    expect(await script().run(personEmail)).toMatchObject({
      found: "pending",
    });
    expect(await script().run(personEmail)).toMatchObject({ found: "none" });

    expect(await notices()).toEqual([]);
    const person = await passwordSignIn(t, personEmail);
    expect((await statusOf(person)).resetNotice).toBeNull();
  });

  it("keeps the two-step, the sessions and the audit trail when the notice cannot be written", async () => {
    const person = await passwordSignIn(t, personEmail);
    await enableTwoStep(t, personEmail);
    const events = () =>
      t.app.get(Database).client.auditEvent.count({
        where: { action: "user.two-step-reset", entityId: personId },
      });
    const before = await events();
    const down = {
      recordTwoStepResetByOperator: () =>
        Promise.reject(new Error("The notice store is down")),
    };

    await expect(scriptWith(down).run(personEmail)).rejects.toThrow(
      "notice store",
    );

    expect(await stateOf()).not.toBeNull();
    expect(await events()).toBe(before);
    expect(await notices()).toEqual([]);
    expect((await call(t, person, "get", `${API}/auth/me`)).status).toBe(200);
  });

  it("is refused by the database for a row with a role and the flag, or with neither", async () => {
    const db = t.app.get(Database).client;
    const row = (byOperator: boolean, byRole: "SUPPORT" | null) =>
      db.accountNotice.create({
        data: { userId: personId, kind: "two-step-reset", byOperator, byRole },
      });

    await expect(row(true, "SUPPORT")).rejects.toThrow(ONE_ACTOR);
    await expect(row(false, null)).rejects.toThrow(ONE_ACTOR);
    expect(await notices()).toEqual([]);
    await row(true, null);
    await row(false, "SUPPORT");
    expect(await notices()).toHaveLength(2);
  });
});
