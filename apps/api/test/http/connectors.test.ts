import {
  ROLES,
  connectorListResponseSchema,
  connectorResponseSchema,
  type ConnectorSummary,
} from "@orderpilot/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Database } from "../../src/database/database.js";
import { CONNECTOR_PROBE } from "../../src/modules/connectors/connector-probe.js";
import { SYSTEM_CONNECTOR } from "../../src/modules/connectors/system-connector.token.js";
import { RealisticFront } from "../../src/modules/connectors/testing/realistic-front.contract.js";
import {
  startMock,
  type StartedMock,
} from "../../src/modules/connectors/testing/start-mock-business-central.contract.js";
import { CachingConnector } from "../../src/modules/connectors/caching-connector.js";
import {
  API,
  auditEvents,
  call,
  demoSignIn,
  type Browser,
} from "../support/auth.js";
import { resetTestData } from "../support/reset.js";
import { createTestApp, type TestApp } from "../support/test-app.js";

const LIST = `${API}/connectors`;
const check = (key: string): string => `${API}/connectors/${key}/check`;

const bodyOf = (res: { body: unknown }): ConnectorSummary[] =>
  connectorListResponseSchema.parse(res.body).data;

describe("the connectors routes over the synthetic source", () => {
  let t: TestApp;
  const sessions = new Map<string, Browser>();
  const as = (role: string): Browser => {
    const found = sessions.get(role);
    if (!found) throw new Error(`no session for ${role}`);
    return found;
  };

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp();
    for (const role of ROLES) sessions.set(role, await demoSignIn(t, role));
  });
  afterAll(async () => {
    await t.close();
  });

  it("answers 401 with no session on both routes", async () => {
    expect((await call(t, null, "get", LIST)).status).toBe(401);
    expect(
      (await call(t, null, "post", check("offline"), { csrf: true })).status,
    ).toBe(401);
  });

  it("answers 403 to every role without settings.manage, and audits each refusal", async () => {
    const others = ROLES.filter((role) => role !== "SYSTEM_ADMIN");
    const before = (await auditEvents(t)).filter(
      (e) => e.action === "auth.permission.refused",
    ).length;
    for (const role of others) {
      expect((await call(t, as(role), "get", LIST)).status, role).toBe(403);
      const res = await call(t, as(role), "post", check("offline"), {
        csrf: true,
      });
      expect(res.status, role).toBe(403);
    }
    const refused = (await auditEvents(t)).filter(
      (e) => e.action === "auth.permission.refused",
    );
    expect(refused.length).toBe(before + others.length * 2);
  });

  it("lists the offline connector for the System admin, as a mock, with the app-owned kinds synthetic", async () => {
    const res = await call(t, as("SYSTEM_ADMIN"), "get", LIST);
    expect(res.status).toBe(200);
    const [only, ...rest] = bodyOf(res);
    expect(rest).toEqual([]);
    expect(only).toMatchObject({
      key: "offline",
      source: "synthetic",
      mock: true,
      status: "up",
    });
    expect(only?.kinds.every((k) => k.owner === "synthetic")).toBe(true);
    expect(only?.kinds.map((k) => k.kind)).toEqual([
      "items",
      "customers",
      "vendors",
      "vendorBankAccounts",
      "stockLevels",
      "salesOrders",
      "purchaseOrders",
      "sprs",
      "lastAgreedPrices",
      "itemSales",
    ]);
  });

  it("writes no audit event for a read of the list, and one for a check a person asked for", async () => {
    const admin = as("SYSTEM_ADMIN");
    const before = (await auditEvents(t)).length;
    await call(t, admin, "get", LIST);
    expect((await auditEvents(t)).length).toBe(before);
    const res = await call(t, admin, "post", check("offline"), { csrf: true });
    expect(res.status).toBe(200);
    expect(connectorResponseSchema.parse(res.body).data.status).toBe("up");
    const events = (await auditEvents(t)).slice(before);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      action: "connector.checked",
      entityType: "Connector",
      entityId: "offline",
      changes: { status: "up" },
      actor: {
        kind: "user",
        role: "SYSTEM_ADMIN",
        userId: admin.session.user.id,
      },
    });
  });

  it("refuses a check without a CSRF token", async () => {
    const res = await call(t, as("SYSTEM_ADMIN"), "post", check("offline"));
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ error: { code: "CSRF_INVALID" } });
  });

  it("answers an unknown key with 404 in the envelope and audits the refusal", async () => {
    const before = (await auditEvents(t)).length;
    const res = await call(t, as("SYSTEM_ADMIN"), "post", check("nope"), {
      csrf: true,
    });
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({
      error: { code: "NOT_FOUND", traceId: expect.any(String) as unknown },
    });
    const events = (await auditEvents(t)).slice(before);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      action: "connector.check.refused",
      entityId: "nope",
      changes: { reason: "unknown-key" },
    });
  });

  it("answers 400 to a key that is not plain, before any connector or audit row is touched", async () => {
    const before = (await auditEvents(t)).length;
    const odd = ["%00", "a%0Ab", "a%20b%3C", "Offline", "-x", "k".repeat(41)];
    for (const key of odd) {
      const res = await call(t, as("SYSTEM_ADMIN"), "post", check(key), {
        csrf: true,
      });
      expect(res.status, key).toBe(400);
      expect(res.body, key).toMatchObject({
        error: { code: "VALIDATION_FAILED" },
      });
    }
    expect((await auditEvents(t)).length).toBe(before);
  });

  it("answers 403 once settings.manage is taken from the System admin in the matrix", async () => {
    const database = t.app.get(Database).client;
    await database.rolePermission.delete({
      where: {
        role_permission: {
          role: "SYSTEM_ADMIN",
          permission: "settings.manage",
        },
      },
    });
    try {
      expect((await call(t, as("SYSTEM_ADMIN"), "get", LIST)).status).toBe(403);
    } finally {
      await database.rolePermission.create({
        data: { role: "SYSTEM_ADMIN", permission: "settings.manage" },
      });
    }
    expect((await call(t, as("SYSTEM_ADMIN"), "get", LIST)).status).toBe(200);
  });

  it("gives the status module the same connector the readers use, through the probe", () => {
    const readers = t.app.get<unknown>(SYSTEM_CONNECTOR, { strict: false });
    const probe = t.app.get<unknown>(CONNECTOR_PROBE, { strict: false });
    expect(probe).toBe(readers);
  });
});

describe("the connectors routes over Business Central (the adapter over the mock)", () => {
  let t: TestApp;
  let mock: StartedMock;
  let front: RealisticFront;
  let admin: Browser;

  beforeAll(async () => {
    await resetTestData();
    mock = await startMock();
    front = await new RealisticFront(mock.base).start();
    t = await createTestApp({
      MASTER_DATA_SOURCE: "business-central",
      BC_API_URL: front.apiUrl,
      BC_TOKEN_URL: front.tokenUrl,
      BC_COMPANY: "SPECTRA-MOCK",
      BC_CLIENT_ID: mock.clientId,
      BC_CLIENT_SECRET: mock.clientSecret,
      BC_IS_MOCK: "true",
      BC_MAX_ATTEMPTS: "1",
      BANK_FINGERPRINT_KEY: "made-up-fingerprint-key-for-this-test-0001",
    });
    admin = await demoSignIn(t, "SYSTEM_ADMIN");
  });
  afterAll(async () => {
    await t.close();
    await front.stop();
    await mock.close();
  });

  it("is one connector for the whole app, with the cache around the adapter", () => {
    const readers = t.app.get<unknown>(SYSTEM_CONNECTOR, { strict: false });
    const probe = t.app.get<unknown>(CONNECTOR_PROBE, { strict: false });
    expect(probe).toBe(readers);
    expect(readers).toBeInstanceOf(CachingConnector);
  });

  it("lists Business Central as up, with the five record kinds read through it and four synthetic", async () => {
    const res = await call(t, admin, "get", LIST);
    expect(res.status).toBe(200);
    const [only] = bodyOf(res);
    expect(only).toMatchObject({
      key: "business-central",
      source: "business-central",
      mock: true,
      status: "up",
      detail: "Business Central answered",
    });
    const owners = Object.fromEntries(
      only?.kinds.map((k) => [k.kind, k.owner]) ?? [],
    );
    expect(owners).toMatchObject({
      items: "connector",
      customers: "connector",
      vendors: "connector",
      vendorBankAccounts: "connector",
      stockLevels: "connector",
      salesOrders: "synthetic",
      purchaseOrders: "synthetic",
      sprs: "synthetic",
      lastAgreedPrices: "synthetic",
      itemSales: "synthetic",
    });
  });

  it("shows none of the address, token address, client id, secret, company or tenant", async () => {
    const lists = await call(t, admin, "get", LIST);
    const checked = await call(t, admin, "post", check("business-central"), {
      csrf: true,
    });
    const text = JSON.stringify([lists.body, checked.body]);
    for (const secret of [
      front.apiUrl,
      front.tokenUrl,
      front.base,
      mock.clientId,
      mock.clientSecret,
      "SPECTRA-MOCK",
      front.tenant,
      front.environment,
      "127.0.0.1",
    ]) {
      expect(text.includes(secret), secret).toBe(false);
    }
  });

  it("sends no request for a second check within ten seconds", async () => {
    await call(t, admin, "post", check("business-central"), { csrf: true });
    const mark = front.requests.length;
    const res = await call(t, admin, "post", check("business-central"), {
      csrf: true,
    });
    expect(res.status).toBe(200);
    expect(front.requests.length).toBe(mark);
  });

  it("reports a closed mock as down with a fixed phrase and still answers 200", async () => {
    const closedMock = await startMock();
    const closedFront = await new RealisticFront(closedMock.base).start();
    const target = await createTestApp({
      MASTER_DATA_SOURCE: "business-central",
      BC_API_URL: closedFront.apiUrl,
      BC_TOKEN_URL: closedFront.tokenUrl,
      BC_COMPANY: "SPECTRA-MOCK",
      BC_CLIENT_ID: closedMock.clientId,
      BC_CLIENT_SECRET: closedMock.clientSecret,
      BC_IS_MOCK: "true",
      BC_MAX_ATTEMPTS: "1",
      BANK_FINGERPRINT_KEY: "made-up-fingerprint-key-for-this-test-0001",
    });
    try {
      const browser = await demoSignIn(target, "SYSTEM_ADMIN");
      await closedFront.stop();
      await closedMock.close();
      const res = await call(
        target,
        browser,
        "post",
        check("business-central"),
        {
          csrf: true,
        },
      );
      expect(res.status).toBe(200);
      const summary = connectorResponseSchema.parse(res.body).data;
      expect(summary.status).toBe("down");
      expect(summary.detail).not.toBeNull();
      expect(JSON.stringify(res.body)).not.toContain("127.0.0.1");
      // The row of the earlier check keeps its answered time: a down check never moves it.
      expect(summary.answeredAt).not.toBe(summary.checkedAt);
    } finally {
      await target.close();
    }
  });
});
