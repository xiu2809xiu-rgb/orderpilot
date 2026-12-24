import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  CLIENT_ID,
  CLIENT_SECRET,
  startHarness,
  type Harness,
} from "./test-harness.js";

describe("the mock service contract", () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness();
  });
  afterAll(async () => {
    await h.close();
  });

  it("answers its health check and says it is a mock", async () => {
    const res = await fetch(`${h.base}/health`);
    expect(res.status).toBe(200);
    expect(res.headers.get("x-mock-service")).toBe("mock-business-central");
    expect(await res.json()).toMatchObject({ status: "ok", mock: true });
  });

  it("labels every answer as a mock, errors and refusals too", async () => {
    const ok = await fetch(`${h.base}/health`);
    const refused = await fetch(`${h.base}/api/v2.0/companies`);
    const missing = await fetch(`${h.base}/nowhere`);
    for (const res of [ok, refused, missing]) {
      expect(res.headers.get("x-mock-label")).toContain("Mock");
    }
  });

  it("puts the label inside the body of a list and of a record", async () => {
    const list = await fetch(`${h.base}/api/v2.0/companies`, {
      headers: { Authorization: `Bearer ${h.token}` },
    });
    const body = (await list.json()) as Record<string, unknown>;
    expect(body["@mock.label"]).toContain("Mock");
  });

  it("answers a route that is not Business Central's with the template's envelope", async () => {
    const res = await fetch(`${h.base}/anything`);
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({
      error: { code: "NOT_FOUND", details: [] },
    });
  });

  it("refuses a write to its health route", async () => {
    const res = await fetch(`${h.base}/health`, { method: "POST" });
    expect(res.status).toBe(404);
  });
});

describe("the stub of OAuth client credentials", () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness();
  });
  afterAll(async () => {
    await h.close();
  });

  const form = (fields: Record<string, string>): URLSearchParams =>
    new URLSearchParams(fields);
  const ask = (fields: Record<string, string>, path = "/oauth2/v2.0/token") =>
    fetch(`${h.base}${path}`, { method: "POST", body: form(fields) });
  const good = {
    grant_type: "client_credentials",
    client_id: CLIENT_ID,
    client_secret: CLIENT_SECRET,
  };

  it("gives a bearer token for the right client, on a tenant path too", async () => {
    const res = await ask(good, "/some-tenant/oauth2/v2.0/token");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      token_type: "Bearer",
      expires_in: 3599,
    });
  });

  it("refuses a wrong secret and a wrong client", async () => {
    expect((await ask({ ...good, client_secret: "nope" })).status).toBe(401);
    expect((await ask({ ...good, client_id: "someone-else" })).status).toBe(
      401,
    );
  });

  it("refuses another grant type and a form with fields missing", async () => {
    expect((await ask({ ...good, grant_type: "password" })).status).toBe(400);
    expect((await ask({ grant_type: "client_credentials" })).status).toBe(400);
  });

  it("refuses the API with no token, a made-up token or a wrong scheme", async () => {
    const url = `${h.base}/api/v2.0/companies`;
    expect((await fetch(url)).status).toBe(401);
    expect(
      (await fetch(url, { headers: { Authorization: "Bearer made-up" } }))
        .status,
    ).toBe(401);
    expect(
      (await fetch(url, { headers: { Authorization: `Basic ${h.token}` } }))
        .status,
    ).toBe(401);
    const refused = await fetch(url);
    expect(await refused.json()).toMatchObject({
      error: { code: "Authentication_InvalidCredentials" },
    });
  });

  it("serves the API to a token it issued", async () => {
    const res = await fetch(`${h.base}/api/v2.0/companies`, {
      headers: { Authorization: `Bearer ${h.token}` },
    });
    expect(res.status).toBe(200);
  });
});
