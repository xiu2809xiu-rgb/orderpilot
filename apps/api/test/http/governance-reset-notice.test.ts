import {
  twoStepStatusResponseSchema,
  type TwoStepStatus,
} from "@orderpilot/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AppConfig } from "../../src/config/app-config.js";
import { Database } from "../../src/database/database.js";
import { TwoStepRepository } from "../../src/two-step/two-step.repository.js";
import {
  API,
  auditEvents,
  call,
  demoSignIn,
  emailForRole,
  passwordSignIn,
  type Browser,
} from "../support/auth.js";
import { inProduction } from "../support/production-config.js";
import { resetTestData } from "../support/reset.js";
import { createTestApp, testEnv, type TestApp } from "../support/test-app.js";
import {
  FIXED_NOW,
  clearTwoStep,
  enableTwoStep,
  errorCodeOf,
} from "../support/two-step.js";

const STATUS = `${API}/auth/two-step`;
const SEEN = `${API}/auth/two-step/reset-notice/seen`;
const SEEN_ACTION = "user.two-step-reset.notice-seen";
const UNKNOWN_ID = "00000000-0000-7000-8000-0000000003ff";
/** The database and this process may disagree on the time by a little. */
const CLOCK_SLACK_MS = 2000;

/**
 * The notice that tells a person an administrator reset their two-step (#390).
 * Only area 4's rules are tested here; two-step-reset.test.ts still pins the
 * reset itself and its audit event, unchanged.
 */
describe("the notice to a person whose two-step was reset", () => {
  let t: TestApp;
  let admin: Browser;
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
    admin = await demoSignIn(t, "SYSTEM_ADMIN");
  });

  const reset = (id: string) =>
    call(t, admin, "post", `${API}/users/${id}/two-step/reset`, {
      csrf: true,
    });
  /** The person turns two-step on, and the administrator resets it. */
  const resetTheirs = async () => {
    await enableTwoStep(t, personEmail);
    const res = await reset(personId);
    expect(res.body).toMatchObject({ data: { wasOn: true } });
  };
  const statusOf = async (browser: Browser): Promise<TwoStepStatus> => {
    const res = await call(t, browser, "get", STATUS);
    expect(res.status).toBe(200);
    return twoStepStatusResponseSchema.parse(res.body).data;
  };
  const markSeen = (browser: Browser, body: object) =>
    call(t, browser, "post", SEEN, { csrf: true, body });
  const notices = () =>
    t.app.get(Database).client.accountNotice.findMany({
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
  const seenEvents = async () =>
    (await auditEvents(t)).filter((e) => e.action === SEEN_ACTION);

  it("tells the person when and which role reset it, and nothing that names the administrator", async () => {
    const before = Date.now();
    await resetTheirs();
    const after = Date.now();

    const person = await passwordSignIn(t, personEmail);
    const res = await call(t, person, "get", STATUS);

    const status = twoStepStatusResponseSchema.parse(res.body).data;
    expect(status.state).toBe("off");
    const [stored] = await notices();
    expect(status.resetNotice).toEqual({
      id: stored?.id,
      at: stored?.createdAt.toISOString(),
      byOperator: false,
      byRole: "SYSTEM_ADMIN",
    });
    const at = Date.parse(status.resetNotice?.at ?? "");
    expect(at).toBeGreaterThanOrEqual(before - CLOCK_SLACK_MS);
    expect(at).toBeLessThanOrEqual(after + CLOCK_SLACK_MS);
    const who = admin.session.user;
    for (const trace of [who.id, who.email, who.displayName]) {
      expect(res.text).not.toContain(trace);
    }
  });

  it("waits through the sign-out the reset forces, for the person's next sign-in", async () => {
    const before = await passwordSignIn(t, personEmail);
    await resetTheirs();

    expect((await call(t, before, "get", `${API}/auth/me`)).status).toBe(401);
    const again = await passwordSignIn(t, personEmail);
    expect((await statusOf(again)).resetNotice?.byRole).toBe("SYSTEM_ADMIN");
  });

  it("is not written for a setup nobody confirmed, a person with nothing on, or one's own account", async () => {
    await t.app
      .get(TwoStepRepository)
      .startSetup(personId, "pending", FIXED_NOW);
    expect((await reset(personId)).body).toEqual({
      data: { wasOn: false, sessionsEnded: 0 },
    });
    expect((await reset(personId)).body).toEqual({
      data: { wasOn: false, sessionsEnded: 0 },
    });
    expect((await reset(admin.session.user.id)).status).toBe(409);

    expect(await notices()).toEqual([]);
    const person = await passwordSignIn(t, personEmail);
    expect((await statusOf(person)).resetNotice).toBeNull();
    expect((await statusOf(admin)).resetNotice).toBeNull();
  });

  it("is marked seen by the person, once, and that is audited once", async () => {
    await resetTheirs();
    const person = await passwordSignIn(t, personEmail);
    const id = (await statusOf(person)).resetNotice?.id;
    const before = (await seenEvents()).length;

    const first = await markSeen(person, { id });

    expect(first.status).toBe(200);
    expect(
      twoStepStatusResponseSchema.parse(first.body).data.resetNotice,
    ).toBeNull();
    const written = await seenEvents();
    expect(written).toHaveLength(before + 1);
    expect(written.at(-1)).toMatchObject({
      entityType: "User",
      entityId: personId,
      actor: { kind: "user", userId: personId },
      changes: { noticeId: id, noticesSeen: 1 },
    });
    expect((await notices())[0]?.seenAt).not.toBeNull();

    const second = await markSeen(person, { id });

    expect(second.status).toBe(200);
    expect(
      twoStepStatusResponseSchema.parse(second.body).data.resetNotice,
    ).toBeNull();
    expect(await seenEvents()).toHaveLength(before + 1);
    expect((await statusOf(person)).resetNotice).toBeNull();
  });

  it("cannot be marked seen by anyone else, the administrator who reset it included", async () => {
    await resetTheirs();
    const person = await passwordSignIn(t, personEmail);
    const id = (await statusOf(person)).resetNotice?.id;
    const before = (await seenEvents()).length;
    const someoneElse = await demoSignIn(t, "SUPPORT");

    for (const browser of [admin, someoneElse]) {
      const res = await markSeen(browser, { id });
      expect(res.status).toBe(404);
      expect(errorCodeOf(res)).toBe("NOT_FOUND");
    }
    const unknown = await markSeen(person, { id: UNKNOWN_ID });
    expect(unknown.status).toBe(404);
    expect((await markSeen(person, { id: "not-an-id" })).status).toBe(400);
    const noCsrf = await call(t, person, "post", SEEN, { body: { id } });
    expect(noCsrf.status).toBe(403);
    expect(errorCodeOf(noCsrf)).toBe("CSRF_INVALID");
    expect((await call(t, null, "post", SEEN, { body: { id } })).status).toBe(
      401,
    );

    expect((await statusOf(person)).resetNotice?.id).toBe(id);
    expect((await notices())[0]?.seenAt).toBeNull();
    expect(await seenEvents()).toHaveLength(before);
  });

  it("shows the newer of two resets, and seeing it clears both", async () => {
    await resetTheirs();
    await resetTheirs();
    const [older, newer] = await notices();
    const person = await passwordSignIn(t, personEmail);
    expect((await statusOf(person)).resetNotice?.id).toBe(newer?.id);

    await markSeen(person, { id: newer?.id });

    expect((await notices()).map((n) => n.seenAt === null)).toEqual([
      false,
      false,
    ]);
    expect(older?.id).not.toBe(newer?.id);
    expect((await seenEvents()).at(-1)?.changes).toMatchObject({
      noticeId: newer?.id,
      noticesSeen: 2,
    });
  });

  it("keeps a newer notice when an older one is marked seen", async () => {
    await resetTheirs();
    const [older] = await notices();
    await resetTheirs();
    const newer = (await notices())[1];
    const person = await passwordSignIn(t, personEmail);

    const res = await markSeen(person, { id: older?.id });

    expect(res.status).toBe(200);
    expect(
      twoStepStatusResponseSchema.parse(res.body).data.resetNotice?.id,
    ).toBe(newer?.id);
    expect((await notices()).map((n) => n.seenAt === null)).toEqual([
      false,
      true,
    ]);
  });
});

describe("the reset notice, with the app in production", () => {
  let t: TestApp;

  beforeAll(async () => {
    await resetTestData();
    const production = inProduction(AppConfig.fromEnv(testEnv()));
    t = await createTestApp({}, [], (b) =>
      b.overrideProvider(AppConfig).useValue(production),
    );
  });
  afterAll(async () => {
    await t.close();
  });

  it("is never written, because the reset itself is refused there", async () => {
    const email = await emailForRole("LOGISTICS");
    const id = (await passwordSignIn(t, email)).session.user.id;
    await enableTwoStep(t, email);
    const admin = await demoSignIn(t, "SYSTEM_ADMIN");

    const res = await call(
      t,
      admin,
      "post",
      `${API}/users/${id}/two-step/reset`,
      {
        csrf: true,
      },
    );

    expect(res.status).toBe(409);
    expect(await t.app.get(Database).client.accountNotice.count()).toBe(0);
  });
});
