import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AccountNoticeRepository } from "../../src/modules/governance/account-notice.repository.js";
import { AuditService } from "../../src/audit/audit.service.js";
import { Database } from "../../src/database/database.js";
import { RefreshTokenRepository } from "../../src/sessions/refresh-token.repository.js";
import {
  formatRecoveryCode,
  generateRecoveryCodes,
  hashRecoveryCode,
} from "../../src/two-step/domain/recovery-codes.js";
import { SecretBox } from "../../src/two-step/domain/secret-box.js";
import { RecoveryCodeRepository } from "../../src/two-step/recovery-code.repository.js";
import { TwoStepRepository } from "../../src/two-step/two-step.repository.js";
import { reportLines } from "../../src/users/operator/two-step-reset-report.js";
import {
  ACTOR_NAME,
  TwoStepOperatorReset,
} from "../../src/users/operator/two-step-reset.service.js";
import { UserRepository } from "../../src/users/user.repository.js";
import { resetTestData, testConfig } from "../support/reset.js";
import { createTestContext, type TestContext } from "../support/test-app.js";
import { FIXED_NOW, RFC_SEED, rfcSeedBase32 } from "../support/two-step.js";

interface EventRow {
  actorKind: string;
  actorUserId: string | null;
  actorLabel: string | null;
  action: string;
  entityId: string;
  summary: string;
  traceId: string;
  ip: string | null;
  changes: Record<string, unknown> | null;
}

describe("the operator script that resets two-step (#389, ADR 0080)", () => {
  let t: TestContext;
  let client: pg.Client;
  let script: TwoStepOperatorReset;
  let users: UserRepository;
  let secrets: TwoStepRepository;
  let tokens: RefreshTokenRepository;
  let recovery: RecoveryCodeRepository;
  let counter = 0;

  async function makeUser(
    prefix: string,
  ): Promise<{ id: string; email: string }> {
    counter += 1;
    const email = `${prefix}.${String(counter)}@example.test`;
    const user = await users.create({
      email,
      displayName: "Operator Reset Test",
      role: "SYSTEM_ADMIN",
      passwordHash: null,
    });
    return { id: user.id, email };
  }

  /** Two-step on, the way the settings routes leave it, with ten recovery codes. */
  async function turnOn(userId: string): Promise<string[]> {
    const cipher = t.app.get(SecretBox).seal(RFC_SEED, userId);
    await secrets.startSetup(userId, cipher, FIXED_NOW);
    await secrets.activate(userId, null, FIXED_NOW);
    const raw = generateRecoveryCodes(10);
    await recovery.replaceAll(userId, raw.map(hashRecoveryCode));
    return [cipher, ...raw.map(formatRecoveryCode)];
  }

  async function signIn(userId: string, n: number): Promise<void> {
    for (let i = 0; i < n; i += 1) {
      await tokens.create({
        familyId: crypto.randomUUID(),
        userId,
        tokenHash: `operator-test-${userId}-${String(i)}`,
        expiresAt: new Date(Date.now() + 3_600_000),
        demo: false,
        ip: null,
        userAgent: null,
      });
    }
  }

  async function liveSessions(userId: string): Promise<number> {
    return t.app.get(Database).client.refreshToken.count({
      where: { userId, revokedAt: null },
    });
  }

  async function lastSequence(): Promise<number> {
    const { rows } = await client.query<{ last: string }>(
      'SELECT coalesce(max("sequence"), 0) AS last FROM "AuditEvent"',
    );
    return Number(rows[0]?.last);
  }

  async function eventsAfter(sequence: number): Promise<EventRow[]> {
    const { rows } = await client.query<EventRow>(
      `SELECT "actorKind", "actorUserId", "actorLabel", "action", "entityId", "summary", "traceId", "ip", "changes"
       FROM "AuditEvent" WHERE "sequence" > $1 ORDER BY "sequence"`,
      [sequence],
    );
    return rows;
  }

  beforeAll(async () => {
    await resetTestData({ seed: false });
    t = await createTestContext();
    users = t.app.get(UserRepository);
    secrets = t.app.get(TwoStepRepository);
    tokens = t.app.get(RefreshTokenRepository);
    recovery = t.app.get(RecoveryCodeRepository);
    script = new TwoStepOperatorReset(
      users,
      secrets,
      tokens,
      t.app.get(AuditService),
      t.app.get(Database),
      t.app.get(AccountNoticeRepository),
    );
    client = new pg.Client({ connectionString: testConfig().database.url });
    await client.connect();
  });
  afterAll(async () => {
    await client.end();
    await t.close();
    await resetTestData();
  });

  it("clears an active two-step, ends every session and writes one event by the script", async () => {
    const person = await makeUser("active");
    await turnOn(person.id);
    await signIn(person.id, 3);
    const other = await makeUser("bystander");
    await signIn(other.id, 2);
    const before = await lastSequence();

    const result = await script.run(person.email);

    expect(result).toEqual({
      outcome: "checked",
      email: person.email,
      found: "active",
      sessionsEnded: 3,
    });
    expect(await secrets.stateOf(person.id)).toBeNull();
    expect(await recovery.countUnused(person.id)).toBe(0);
    expect(await liveSessions(person.id)).toBe(0);
    expect(await liveSessions(other.id)).toBe(2);
    const events = await eventsAfter(before);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      actorKind: "system",
      actorUserId: null,
      actorLabel: ACTOR_NAME,
      action: "user.two-step-reset",
      entityId: person.id,
      ip: null,
      changes: { sessionsEnded: 3 },
    });
    expect(events[0]?.summary).toContain("two-step:reset");
    expect(events[0]?.traceId).toMatch(/^operator-/);
    expect(Object.keys(events[0]?.changes ?? {})).not.toContain("reason");
    const report = await t.app.get(AuditService).verify();
    expect(report.ok).toBe(true);
  });

  it("removes a pending setup, leaves the sessions and audits it", async () => {
    const person = await makeUser("pending");
    await secrets.startSetup(
      person.id,
      t.app.get(SecretBox).seal(RFC_SEED, person.id),
      FIXED_NOW,
    );
    await signIn(person.id, 2);
    const before = await lastSequence();

    const result = await script.run(person.email);

    expect(result).toMatchObject({ found: "pending", sessionsEnded: 0 });
    expect(await secrets.stateOf(person.id)).toBeNull();
    expect(await liveSessions(person.id)).toBe(2);
    const events = await eventsAfter(before);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      actorKind: "system",
      actorLabel: ACTOR_NAME,
      action: "user.two-step-reset",
      entityId: person.id,
      changes: { wasOn: false, pendingRemoved: true },
    });
    expect((await t.app.get(AuditService).verify()).ok).toBe(true);
  });

  it("changes nothing and writes no event when two-step is off", async () => {
    const person = await makeUser("off");
    await signIn(person.id, 2);
    const before = await lastSequence();

    const result = await script.run(person.email);

    expect(result).toMatchObject({ found: "none", sessionsEnded: 0 });
    expect(await liveSessions(person.id)).toBe(2);
    expect(await eventsAfter(before)).toHaveLength(0);
  });

  it("says so, and changes nothing, for an email no account has", async () => {
    const person = await makeUser("bystander-two");
    await turnOn(person.id);
    await signIn(person.id, 1);
    const before = await lastSequence();

    const result = await script.run("nobody.389@example.test");

    expect(result).toEqual({
      outcome: "unknown-email",
      email: "nobody.389@example.test",
    });
    expect(reportLines(result).join("\n")).toContain(
      "No account has the email",
    );
    expect(await secrets.stateOf(person.id)).not.toBeNull();
    expect(await liveSessions(person.id)).toBe(1);
    expect(await eventsAfter(before)).toHaveLength(0);
  });

  it("matches the email without regard to case, as sign-in does", async () => {
    const person = await makeUser("mixedcase");
    await turnOn(person.id);

    const result = await script.run(person.email.toUpperCase());

    expect(result).toMatchObject({ found: "active", email: person.email });
    expect(await secrets.stateOf(person.id)).toBeNull();
  });

  it("prints no secret, setup key or recovery code", async () => {
    const person = await makeUser("quiet");
    const secretsSeen = await turnOn(person.id);
    await signIn(person.id, 1);

    const printed = reportLines(await script.run(person.email)).join("\n");

    expect(printed).toContain(person.email);
    expect(printed).toContain("Sessions ended: 1.");
    for (const secret of [...secretsSeen, rfcSeedBase32()]) {
      expect(printed).not.toContain(secret);
    }
  });
});
