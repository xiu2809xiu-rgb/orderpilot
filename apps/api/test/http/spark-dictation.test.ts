import {
  errorEnvelopeSchema,
  sparkDictationResponseSchema,
} from "@orderpilot/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  API,
  auditEvents,
  call,
  demoSignIn,
  type Browser,
} from "../support/auth.js";
import { resetTestData } from "../support/reset.js";
import { createTestApp, type TestApp } from "../support/test-app.js";

const DICTATION = `${API}/spark/dictation`;

describe("Spark's dictation route over HTTP", () => {
  describe("on a deployment that declares its data synthetic", () => {
    let t: TestApp;
    let support: Browser;
    let admin: Browser;
    beforeAll(async () => {
      await resetTestData();
      t = await createTestApp({ DATA_ORIGIN: "synthetic" });
      support = await demoSignIn(t, "SUPPORT");
      admin = await demoSignIn(t, "SYSTEM_ADMIN");
    });
    afterAll(async () => {
      await t.close();
    });

    it("is 401 without a session", async () => {
      const res = await call(t, null, "get", DICTATION);
      expect(res.status).toBe(401);
      expect(errorEnvelopeSchema.parse(res.body).error.code).toBe(
        "UNAUTHENTICATED",
      );
    });

    it("is 403 for the System admin, who lacks spark.use, and the refusal is audited", async () => {
      const requestId = "spark-dictation-admin-1";
      const res = await call(t, admin, "get", DICTATION).set(
        "X-Request-Id",
        requestId,
      );
      expect(res.status).toBe(403);
      const refusals = (await auditEvents(t)).filter(
        (e) =>
          e.action === "auth.permission.refused" && e.traceId === requestId,
      );
      expect(refusals).toHaveLength(1);
      expect(refusals[0]?.changes).toMatchObject({ permission: "spark.use" });
    });

    it("says the browser's speech service may be offered", async () => {
      const res = await call(t, support, "get", DICTATION);
      expect(res.status, res.text).toBe(200);
      expect(sparkDictationResponseSchema.parse(res.body).data).toEqual({
        browserService: true,
      });
    });
  });

  describe("on a deployment that declares its data real", () => {
    let t: TestApp;
    let support: Browser;
    beforeAll(async () => {
      await resetTestData();
      t = await createTestApp({ DATA_ORIGIN: "real" });
      support = await demoSignIn(t, "SUPPORT");
    });
    afterAll(async () => {
      await t.close();
    });

    it("says the speech service may not be offered", async () => {
      const res = await call(t, support, "get", DICTATION);
      expect(res.status, res.text).toBe(200);
      expect(sparkDictationResponseSchema.parse(res.body).data).toEqual({
        browserService: false,
      });
    });
  });
});
