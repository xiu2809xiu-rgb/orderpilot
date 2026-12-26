import { itemListSchema } from "@orderpilot/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seedVendorBankBaselines } from "../../src/modules/governance/bank-baseline-seed.js";
import { RealisticFront } from "../../src/modules/connectors/testing/realistic-front.contract.js";
import {
  startMock,
  type StartedMock,
} from "../../src/modules/connectors/testing/start-mock-business-central.contract.js";
import { API, call, demoSignIn, type Browser } from "../support/auth.js";
import { resetTestData } from "../support/reset.js";
import { createTestApp, type TestApp } from "../support/test-app.js";

const ITEMS = `${API}/master-data/items`;

describe("master data with MASTER_DATA_SOURCE=business-central (the adapter over the mock)", () => {
  let t: TestApp;
  let mock: StartedMock;
  let front: RealisticFront;
  let support: Browser;
  let warehouse: Browser;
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
      // One attempt, so the outage case does not wait through back-off.
      BC_MAX_ATTEMPTS: "1",
      BANK_FINGERPRINT_KEY: "made-up-fingerprint-key-for-this-test-0001",
    });
    support = await demoSignIn(t, "SUPPORT");
    warehouse = await demoSignIn(t, "WAREHOUSE");
    admin = await demoSignIn(t, "SYSTEM_ADMIN");
  });
  afterAll(async () => {
    await t.close();
    await front.stop();
    await mock.close();
  });

  it("answers 401 with no session and 403 without orders.read, as in synthetic mode", async () => {
    expect((await call(t, null, "get", ITEMS)).status).toBe(401);
    expect((await call(t, admin, "get", ITEMS)).status).toBe(403);
    expect((await call(t, warehouse, "get", ITEMS)).status).toBe(200);
  });

  it("answers the item list from Business Central, still stamped as mock", async () => {
    const res = await call(t, support, "get", `${ITEMS}?pageSize=100`);
    expect(res.status).toBe(200);
    const list = itemListSchema.parse(res.body);
    expect(list.meta.mock).toBe(true);
    expect(list.meta.total).toBe(mock.dataset.items.length);
    expect(front.requests.some((r) => r.path.endsWith("/items"))).toBe(true);
  });

  it("reports a connector that cannot be reached as the one 503 envelope, with a trace id and no details", async () => {
    const down = await new RealisticFront(mock.base).start();
    const target = {
      MASTER_DATA_SOURCE: "business-central",
      BC_API_URL: down.apiUrl,
      BC_TOKEN_URL: down.tokenUrl,
      BC_COMPANY: "SPECTRA-MOCK",
      BC_CLIENT_ID: mock.clientId,
      BC_CLIENT_SECRET: mock.clientSecret,
      BC_IS_MOCK: "true",
      BC_MAX_ATTEMPTS: "1",
      BANK_FINGERPRINT_KEY: "made-up-fingerprint-key-for-this-test-0001",
    };
    const outage = await createTestApp(target);
    try {
      const browser = await demoSignIn(outage, "SUPPORT");
      // The front is stopped: nothing answers, as with a closed mock.
      await down.stop();
      const res = await call(outage, browser, "get", ITEMS);
      expect(res.status).toBe(503);
      expect(res.body).toMatchObject({
        error: {
          code: "UPSTREAM_UNAVAILABLE",
          details: null,
          traceId: expect.any(String) as unknown,
        },
      });
      const text = JSON.stringify(res.body);
      expect(text).not.toContain(mock.clientSecret);
      expect(text).not.toContain("127.0.0.1");
      // The bank baseline seed does not stop the start when Business Central is down.
      expect(await seedVendorBankBaselines(outage.app)).toBe(
        "skipped: connector unavailable",
      );
    } finally {
      await outage.close();
    }
  });
});
