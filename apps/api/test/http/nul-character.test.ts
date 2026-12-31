import { errorEnvelopeSchema, type Role } from "@orderpilot/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { API, call, demoSignIn, type Browser } from "../support/auth.js";
import { prismaOf } from "../support/documents.js";
import { resetTestData } from "../support/reset.js";
import { createTestApp, type TestApp } from "../support/test-app.js";

// PostgreSQL stores no text with a NUL character. Each of these but the search of
// the orders reached it once, and was answered as a fault of ours, with a 500.

describe("a NUL character in a request", () => {
  let t: TestApp;
  const signedIn = new Map<Role, Browser>();

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp();
    for (const role of ["SYSTEM_ADMIN", "FINANCE", "SUPPORT"] as const) {
      signedIn.set(role, await demoSignIn(t, role));
    }
  }, 60_000);
  afterAll(async () => {
    await t.close();
  });

  const as = (role: Role): Browser => {
    const browser = signedIn.get(role);
    if (browser === undefined) throw new Error(`nobody signed in as ${role}`);
    return browser;
  };

  it.each<[string, Role, string]>([
    ["/users", "SYSTEM_ADMIN", "search"],
    ["/audit/events", "SYSTEM_ADMIN", "search"],
    ["/audit/events", "SYSTEM_ADMIN", "entityId"],
    ["/governance/bank-holds", "FINANCE", "vendorNo"],
    ["/orders", "SUPPORT", "search"],
  ])("is refused in the query of %s, for %s in %s", async (path, role, key) => {
    const res = await call(t, as(role), "get", `${API}${path}?${key}=a%00b`);
    expect(res.status, res.text).toBe(400);
    expect(errorEnvelopeSchema.parse(res.body).error).toMatchObject({
      code: "VALIDATION_FAILED",
      details: [{ path: key }],
    });
  });

  it("is refused in a body, and nothing is stored", async () => {
    const before = await prismaOf(t).salesOrder.count();
    const res = await call(t, as("SUPPORT"), "post", `${API}/orders`, {
      csrf: true,
      body: {
        customerNo: "C-0001",
        externalDocumentNo: "PO\u0000-77",
        orderDate: "2026-12-31",
        shipmentDate: null,
        prepaymentPercent: "100",
        lines: [{ itemNo: "I-0001", quantity: "2", unitPrice: "857.00" }],
      },
    });
    expect(res.status, res.text).toBe(400);
    expect(errorEnvelopeSchema.parse(res.body).error).toMatchObject({
      code: "VALIDATION_FAILED",
      details: [{ path: "externalDocumentNo" }],
    });
    expect(await prismaOf(t).salesOrder.count()).toBe(before);
  });
});
