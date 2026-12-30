import { NestFactory } from "@nestjs/core";
import {
  authOptionsSchema,
  salesOrderResponseSchema,
  type AuthOptions,
} from "@orderpilot/shared";
import { syntheticDataset } from "@orderpilot/synthetic-data";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppModule } from "../../src/app.module.js";
import { AuditService } from "../../src/audit/audit.service.js";
import { nestOptions } from "../../src/bootstrap/nest-options.js";
import type { AppConfig } from "../../src/config/app-config.js";
import { Database } from "../../src/database/database.js";
import { EMPTIED_TABLES } from "../../src/database/demo-reset/demo-reset.repository.js";
import type { DemoResetResult } from "../../src/database/demo-reset/demo-reset.service.js";
import { demoResetOf } from "../../src/database/demo-reset/demo-reset.wiring.js";
import { runSeed, seedWith } from "../../src/database/seed/run-seed.js";
import { RedisService } from "../../src/redis/redis.service.js";
import { UserRepository } from "../../src/users/user.repository.js";
import {
  API,
  adminByPassword,
  auditEvents,
  call,
  demoSignIn,
  type Browser,
} from "../support/auth.js";
import {
  listObjectKeys,
  makePdf,
  postDocument,
  prismaOf,
} from "../support/documents.js";
import { FLAT_JPEG, putPicture } from "../support/pictures.js";
import { resetTestData, testConfig } from "../support/reset.js";
import { createTestApp, type TestApp } from "../support/test-app.js";

/** The settings of the live demo, with made-up secrets. */
const DEMO = {
  APP_ENV: "demo",
  COOKIE_SECURE: "true",
  JWT_SECRET: "a-long-random-secret-for-this-test-only-0123456789",
  BANK_FINGERPRINT_KEY: "made-up-fingerprint-key-for-this-test-0001",
};
const BACKUP = "db-2026-12-29.dump";
/** A key like those the queues and the sign-in counters leave in Redis. */
const MARKER = "left-by-a-visitor";
/** The one table that is not emptied: the daily AI limit counts from it. */
const KEPT = "AiUsageRecord";

type Tables = Record<string, string[]>;

let sql: pg.Client;

async function tableNames(): Promise<string[]> {
  const { rows } = await sql.query<{ name: string }>(
    `SELECT tablename AS name FROM pg_tables
     WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' ORDER BY 1`,
  );
  return rows.map((row) => row.name);
}

/** Every row of every table, as text. A change anywhere changes this. */
async function everything(): Promise<Tables> {
  const tables: Tables = {};
  for (const name of await tableNames()) {
    const { rows } = await sql.query<{ row: string }>(
      `SELECT to_jsonb(t)::text AS row FROM "${name}" AS t`,
    );
    tables[name] = rows.map(({ row }) => row).sort();
  }
  return tables;
}

/** The same rows without what is new each time a row is written: ids, times and hashes. */
function likeAnyOther(tables: Tables): Tables {
  const plain = (_key: string, value: unknown): unknown => {
    if (typeof value !== "string") return value;
    if (/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(value))
      return "id";
    if (/^\d{4}-\d{2}-\d{2}/.test(value)) return "time";
    // Hashes, sealed values and passwords: long, and one word.
    return /^\S{40,}$/.test(value) ? "made anew" : value;
  };
  return Object.fromEntries(
    Object.entries(tables).map(([name, rows]) => [
      name,
      rows.map((row) => JSON.stringify(JSON.parse(row), plain)).sort(),
    ]),
  );
}

/** What the reset's script does, in a context of its own beside no running site. */
async function resetWith(
  config: AppConfig,
  seedInstead?: (database: Database) => Promise<void>,
): Promise<DemoResetResult> {
  const app = await NestFactory.createApplicationContext(
    AppModule.register(config, "script"),
    nestOptions({ logger: false }),
  );
  try {
    return await demoResetOf(app, () =>
      seedInstead ? seedInstead(app.get(Database)) : seedWith(app),
    ).run(BACKUP);
  } finally {
    await app.close();
  }
}

const ok = (status: number, text: string): void => {
  expect(status, text).toBeGreaterThanOrEqual(200);
  expect(status, text).toBeLessThan(300);
};

/** What people do on the demo in a day. Gives the browser of one of them. */
async function visit(t: TestApp): Promise<Browser> {
  const [customer] = syntheticDataset().customers;
  const [item] = syntheticDataset().items;
  const support = await demoSignIn(t, "SUPPORT");
  const made = await call(t, support, "post", `${API}/orders`, {
    csrf: true,
    body: {
      customerNo: customer?.no,
      externalDocumentNo: "PO-VISITOR-1",
      orderDate: "2026-11-10",
      shipmentDate: null,
      prepaymentPercent: "30",
      lines: [{ itemNo: item?.no, quantity: "5", unitPrice: "12.50" }],
    },
  });
  ok(made.status, made.text);
  const { orderNo } = salesOrderResponseSchema.parse(made.body).data;
  const sent = await call(
    t,
    support,
    "post",
    `${API}/orders/${orderNo}/submit`,
    { csrf: true, body: { version: 1 } },
  );
  ok(sent.status, sent.text);

  const paper = await postDocument(t, support, makePdf("a visitor's own"), {
    attested: true,
    fileName: "a-visitors-own.pdf",
  });
  ok(paper.status, paper.text);
  const picture = await putPicture(t, support, FLAT_JPEG);
  ok(picture.status, picture.text);

  // The two that would spoil the demo for everybody after them.
  const admin = await demoSignIn(t, "SYSTEM_ADMIN");
  const finance = await demoSignIn(t, "FINANCE");
  const off = await call(
    t,
    admin,
    "post",
    `${API}/users/${finance.session.user.id}/disable`,
    { csrf: true },
  );
  ok(off.status, off.text);
  const revoked = await call(
    t,
    await adminByPassword(t),
    "put",
    `${API}/governance/matrix/SUPPORT/permissions/orders.create`,
    { csrf: true, body: { granted: false } },
  );
  ok(revoked.status, revoked.text);

  const usage = (provider: string) => ({
    occurredAt: new Date(),
    feature: "reset-test",
    provider,
    model: "text-model",
    promptVersion: "v1",
    inputTokens: 10,
    outputTokens: 5,
    costUsd: "0.0100",
    latencyMs: 20,
    status: "ok",
    traceId: `usage-of-${provider}`,
  });
  await prismaOf(t).aiUsageRecord.createMany({
    data: [usage("mock"), usage("anthropic")],
  });
  await t.app.get(RedisService).client.set(MARKER, "1");
  return support;
}

async function optionsOf(t: TestApp): Promise<AuthOptions> {
  const res = await call(t, null, "get", `${API}/auth/options`);
  return authOptionsSchema.parse((res.body as { data: unknown }).data);
}

const codeOf = (res: { body: unknown }) =>
  (res.body as { error?: { code?: string } }).error?.code;

beforeAll(async () => {
  sql = new pg.Client({ connectionString: testConfig().database.url });
  await sql.connect();
});
afterAll(async () => {
  await sql.end();
  await resetTestData();
});

describe("the nightly reset of the demo (#731, ADR 0126)", () => {
  let t: TestApp;
  let fresh: Tables;
  let before: Tables;
  let after: Tables;
  let result: DemoResetResult;
  let visitor: Browser;
  let startedAt: number;

  beforeAll(async () => {
    await resetTestData({ seed: false });
    let site = await createTestApp(DEMO);
    await runSeed(site.config);
    fresh = await everything();
    expect((await optionsOf(site)).demoResetAt).toBeUndefined();
    visitor = await visit(site);
    before = await everything();
    // As on the server: the site stops, the script runs, the site starts.
    await site.close();
    startedAt = Date.now();
    result = await resetWith(site.config);
    after = await everything();
    site = await createTestApp(DEMO);
    t = site;
  }, 90_000);
  afterAll(async () => {
    await t.close();
  });

  it("leaves every table as a fresh start leaves it", () => {
    const is = likeAnyOther(after);
    const was = likeAnyOther(fresh);
    // The visit reached what it was meant to reach.
    for (const name of ["SalesOrder", "Document", "ProfilePicture"]) {
      expect(before[name], name).not.toHaveLength(0);
      expect(is[name], name).toHaveLength(0);
    }
    const events = is.AuditEvent?.filter(
      (row) => !row.includes('"action":"demo.reset"'),
    );
    expect(is.AuditEvent).toHaveLength((events?.length ?? 0) + 1);
    expect({ ...is, AuditEvent: events, [KEPT]: [] }).toEqual({
      ...was,
      [KEPT]: [],
    });
  });

  it("knows every table there is", async () => {
    expect([...EMPTIED_TABLES, KEPT].sort()).toEqual(
      (await tableNames()).sort(),
    );
  });

  it("keeps what real AI providers were asked, because the daily limit counts it, and not the mock's calls", () => {
    expect(before[KEPT]).toHaveLength(2);
    expect(after[KEPT]).toHaveLength(1);
    expect(after[KEPT]?.[0]).toContain('"provider": "anthropic"');
  });

  it("deletes the stored files, empties Redis and says how much went", async () => {
    expect(await listObjectKeys()).toEqual([]);
    expect(await t.app.get(RedisService).client.exists(MARKER)).toBe(0);
    expect(result).toEqual({
      removed: {
        orders: 1,
        documents: 1,
        auditEvents: before.AuditEvent?.length,
      },
      filesDeleted: 2,
      filesLeft: 0,
      redisEmptied: true,
    });
  });

  it("starts the audit trail again, ends it with the reset, and leaves it sealed", async () => {
    const events = await auditEvents(t);
    expect(events[0]?.action).toBe("system.seeded");
    const reset = events.filter((event) => event.action === "demo.reset");
    expect(reset).toHaveLength(1);
    expect(reset[0]).toMatchObject({
      actor: { kind: "system", name: "demo reset" },
      entityType: "System",
      entityId: "database",
      changes: { backup: BACKUP, orders: 1, documents: 1 },
    });
    expect(await t.app.get(AuditService).verify()).toMatchObject({ ok: true });
    for (const statement of [
      `UPDATE "AuditEvent" SET "summary" = 'other'`,
      `DELETE FROM "AuditEvent"`,
      `TRUNCATE TABLE "AuditEvent"`,
    ]) {
      await expect(sql.query(statement), statement).rejects.toThrow(
        /append-only/,
      );
    }
  });

  it("tells a sign-in from before what happened, and lets everybody in again", async () => {
    const me = await call(t, visitor, "get", `${API}/auth/me`);
    expect(me.status).toBe(401);
    const renewal = await call(t, visitor, "post", `${API}/auth/refresh`, {
      csrf: true,
    });
    expect(renewal.status).toBe(401);
    expect(codeOf(renewal)).toBe("DEMO_RESET");
    // The one whom a visitor had switched off, and the right that was revoked.
    expect((await demoSignIn(t, "FINANCE")).session.user.role).toBe("FINANCE");
    const support = await demoSignIn(t, "SUPPORT");
    expect(support.session.permissions).toContain("orders.create");
  });

  it("tells the sign-in page when it was", async () => {
    const at = Date.parse((await optionsOf(t)).demoResetAt ?? "");
    expect(at).toBeGreaterThanOrEqual(startedAt);
    expect(at).toBeLessThanOrEqual(Date.now());
  });

  it("can do it again the next night", async () => {
    const first = (await optionsOf(t)).demoResetAt ?? "";
    await resetWith(t.config);
    const second = (await optionsOf(t)).demoResetAt ?? "";
    expect(Date.parse(second)).toBeGreaterThan(Date.parse(first));
    const events = await auditEvents(t);
    expect(events.filter((e) => e.action === "demo.reset")).toHaveLength(1);
  });
});

describe("a reset that must not happen, or that breaks off", () => {
  let site: TestApp;
  let before: Tables;
  let files: string[];

  /** Nothing in the database, the document store or Redis is another than before. */
  async function nothingChanged(): Promise<void> {
    expect(await everything()).toEqual(before);
    expect(await listObjectKeys()).toEqual(files);
    expect(await site.app.get(RedisService).client.exists(MARKER)).toBe(1);
  }

  beforeAll(async () => {
    await resetTestData({ seed: false });
    site = await createTestApp(DEMO);
    await runSeed(site.config);
    await visit(site);
    before = await everything();
    files = (await listObjectKeys()).sort();
    expect(files).toHaveLength(2);
  }, 60_000);
  afterAll(async () => {
    await site.close();
  });

  it("refuses the settings of a laptop", async () => {
    await expect(resetWith(testConfig())).rejects.toThrow(
      'APP_ENV is "local". Only the demo is ever reset.',
    );
    await nothingChanged();
  });

  it("refuses a database with an account that is not the demo's own", async () => {
    const users = site.app.get(UserRepository);
    const { id } = await users.create({
      email: "somebody.else@example.test",
      displayName: "Somebody Else",
      role: "SUPPORT",
      passwordHash: null,
    });
    try {
      const withSomebody = await everything();
      await expect(resetWith(site.config)).rejects.toThrow(
        "1 account is not the demo's own",
      );
      expect(await everything()).toEqual(withSomebody);
    } finally {
      await prismaOf(site).user.delete({ where: { id } });
    }
    await nothingChanged();
  });

  it("puts everything back when the seed fails in the middle, and never waits long for a lock", async () => {
    let limit: unknown;
    await expect(
      resetWith(site.config, async (database) => {
        limit = await database.client.$queryRaw`SHOW lock_timeout`;
        expect(await database.client.user.count()).toBe(0);
        throw new Error("the seed broke off");
      }),
    ).rejects.toThrow("the seed broke off");
    expect(limit).toEqual([{ lock_timeout: "10s" }]);
    await nothingChanged();
    await expect(sql.query(`TRUNCATE TABLE "AuditEvent"`)).rejects.toThrow(
      /append-only/,
    );
  });

  it("stops at a table that is not the app's and points at one that is, and empties neither", async () => {
    await sql.query(
      `CREATE TABLE "NotOurs" ("userId" UUID NOT NULL REFERENCES "User" ("id"))`,
    );
    try {
      await sql.query(`INSERT INTO "NotOurs" SELECT "id" FROM "User" LIMIT 1`);
      const withIt = await everything();
      expect(withIt.NotOurs).toHaveLength(1);
      await expect(resetWith(site.config)).rejects.toThrow(
        /cannot truncate a table referenced in a foreign key constraint/,
      );
      expect(await everything()).toEqual(withIt);
    } finally {
      await sql.query(`DROP TABLE "NotOurs"`);
    }
    await nothingChanged();
  });

  it("refuses a database that the seed did not start", async () => {
    await resetTestData({ seed: false });
    await expect(resetWith(site.config)).rejects.toThrow(
      "The seed did not start this database",
    );
  });
});
