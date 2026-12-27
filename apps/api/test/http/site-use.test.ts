import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { TaskSweepService } from "../../src/modules/workflows/task-sweep.service.js";
import { RedisService } from "../../src/redis/redis.service.js";
import { IN_USE_MS } from "../../src/redis/site-use.js";
import { API, call, demoSignIn } from "../support/auth.js";
import { resetRedis, resetTestData } from "../support/reset.js";
import {
  createTestApp,
  createTestWorker,
  type TestApp,
} from "../support/test-app.js";

// The database may rest while nobody uses the site (#716, ADR 0112). The API
// notes in Redis that somebody does, and the worker's sweeps ask for that.

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("the note that somebody uses the site", () => {
  let t: TestApp;

  beforeAll(async () => {
    await resetTestData();
  });
  // Each test has an API of its own: one that has just noted it says it again a minute later.
  beforeEach(async () => {
    await resetRedis();
    t = await createTestApp({ API_RUNS_JOBS: "false" });
    return () => t.close();
  });
  afterAll(async () => {
    await resetTestData();
  });

  /** How long the note still counts, in milliseconds. Below zero when there is none. */
  const left = () => t.app.get(RedisService).client.pttl("orderpilot:in-use");

  it("is not made for a stranger, a health check or a sign-in alone", async () => {
    expect((await call(t, null, "get", "/health/ready")).status).toBe(200);
    expect((await call(t, null, "get", `${API}/auth/me`)).status).toBe(401);
    expect((await call(t, null, "get", `${API}/orders`)).status).toBe(401);
    await demoSignIn(t, "SUPPORT");
    await pause(100);
    expect(await left()).toBeLessThan(0);
  });

  it("is made by the first request of a signed-in person, for a quarter of an hour", async () => {
    const browser = await demoSignIn(t, "SUPPORT");
    expect((await call(t, browser, "get", `${API}/orders`)).status).toBe(200);
    await vi.waitFor(async () => {
      expect(await left()).toBeGreaterThan(IN_USE_MS - MINUTE);
    });
    expect(await left()).toBeLessThanOrEqual(15 * MINUTE);
  });

  it("brings the worker's sweeps back, which rested while nobody was there", async () => {
    // At the full hour a resting sweep looks by itself, which this test must not meet.
    const toTheHour = HOUR - (Date.now() % HOUR);
    if (toTheHour < 20_000) await pause(toTheHour + 1_000);

    const worker = await createTestWorker({ WORKFLOW_SWEEP_SECONDS: "1" });
    try {
      const sweep = vi.spyOn(worker.app.get(TaskSweepService), "sweep");
      await pause(3_000);
      const soFar = sweep.mock.calls.length;
      expect(soFar).toBeLessThanOrEqual(1);
      await pause(3_000);
      expect(sweep).toHaveBeenCalledTimes(soFar);

      const browser = await demoSignIn(t, "SUPPORT");
      await call(t, browser, "get", `${API}/orders`);
      await vi.waitFor(
        () => {
          expect(sweep.mock.calls.length).toBeGreaterThan(soFar + 1);
        },
        { timeout: 10_000, interval: 100 },
      );
    } finally {
      await worker.close();
    }
  }, 60_000);
});
