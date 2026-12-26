import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Secret } from "../../../common/secret.js";
import { ConnectorError } from "../domain/system-connector.js";
import { OperationBudget } from "../http/connector-runtime.js";
import { JsonHttpClient, type ConnectorLog } from "../http/json-client.js";
import { fakeRuntime } from "../testing/fake-runtime.contract.js";
import { HttpStub, json } from "../testing/http-stub.contract.js";
import { TokenProvider } from "./business-central-auth.js";
import type { BusinessCentralSettings } from "./business-central-settings.js";

const SECRET = "made-up-secret-never-print-0001";
const TOKEN = "made-up-access-token-never-print-0002";

let stub: HttpStub;
beforeEach(async () => {
  stub = await new HttpStub().start();
});
afterEach(async () => {
  await stub.stop();
});

function setup(answer?: (n: number) => Record<string, unknown>) {
  const runtime = fakeRuntime({ random: 0 });
  const lines: string[] = [];
  const log: ConnectorLog = { warn: (m) => lines.push(m) };
  const settings: BusinessCentralSettings = {
    apiUrl: `${stub.base}/api/v2.0`,
    tokenUrl: `${stub.base}/token`,
    scope: "scope-for-test/.default",
    company: "SPECTRA-MOCK",
    clientId: "client-for-test",
    clientSecret: new Secret(SECRET),
    timeoutMs: 500,
    maxAttempts: 3,
    operationDeadlineMs: 20_000,
    maxRows: 50_000,
    cacheSeconds: 0,
    mock: true,
  };
  const client = new JsonHttpClient(
    runtime,
    {
      connectorId: "business-central",
      timeoutMs: 500,
      maxAttempts: 3,
      maxBodyBytes: 1_000_000,
    },
    log,
  );
  const provider = new TokenProvider(settings, client, runtime);
  const budget = new OperationBudget(runtime, 60_000);
  let issued = 0;
  stub.on((_req, res) => {
    issued += 1;
    return json(
      res,
      200,
      answer?.(issued) ?? {
        token_type: "Bearer",
        expires_in: 3599,
        access_token: `${TOKEN}-${String(issued)}`,
      },
    );
  });
  // A fresh budget after the fake clock has moved, as each real read would have.
  const fresh = (): OperationBudget => new OperationBudget(runtime, 60_000);
  return { runtime, provider, budget, fresh, lines };
}

describe("TokenProvider", () => {
  it("sends the client credentials form with grant type, id, secret and scope", async () => {
    const { provider, budget } = setup();
    await provider.token(budget);
    const form = new URLSearchParams(stub.requests[0]?.body);
    expect(form.get("grant_type")).toBe("client_credentials");
    expect(form.get("client_id")).toBe("client-for-test");
    expect(form.get("client_secret")).toBe(SECRET);
    expect(form.get("scope")).toBe("scope-for-test/.default");
  });

  it("makes one request for concurrent callers", async () => {
    const { provider, budget } = setup();
    const tokens = await Promise.all(
      Array.from({ length: 8 }, () => provider.token(budget)),
    );
    expect(new Set(tokens).size).toBe(1);
    expect(stub.requests).toHaveLength(1);
  });

  it("keeps the token until a minute before it expires, then asks again", async () => {
    const { provider, budget, fresh, runtime } = setup();
    await provider.token(budget);
    runtime.fake.advance((3599 - 61) * 1000);
    await provider.token(fresh());
    expect(stub.requests).toHaveLength(1);
    runtime.fake.advance(2 * 1000);
    const second = await provider.token(fresh());
    expect(stub.requests).toHaveLength(2);
    expect(second.endsWith("-2")).toBe(true);
  });

  it("replaces a token that lives a minute or less at half its life", async () => {
    const { provider, budget, runtime, fresh } = setup(() => ({
      token_type: "Bearer",
      expires_in: 40,
      access_token: TOKEN,
    }));
    await provider.token(budget);
    runtime.fake.advance(19_000);
    await provider.token(fresh());
    expect(stub.requests).toHaveLength(1);
    runtime.fake.advance(2000);
    await provider.token(fresh());
    expect(stub.requests).toHaveLength(2);
  });

  it("reads expires_in as a number or a numeric string", async () => {
    for (const expires_in of [3599, "3599"]) {
      const { provider, budget, runtime, fresh } = setup(() => ({
        token_type: "Bearer",
        expires_in,
        access_token: TOKEN,
      }));
      const before = stub.requests.length;
      await provider.token(budget);
      runtime.fake.advance(3000 * 1000);
      await provider.token(fresh());
      expect(stub.requests.length - before, String(expires_in)).toBe(1);
    }
  });

  it("accepts bearer in any case and refuses another type", async () => {
    const lower = setup(() => ({
      token_type: "bearer",
      expires_in: 3599,
      access_token: TOKEN,
    }));
    await expect(lower.provider.token(lower.budget)).resolves.toBe(TOKEN);
    const basic = setup(() => ({
      token_type: "Basic",
      expires_in: 3599,
      access_token: TOKEN,
    }));
    await expect(basic.provider.token(basic.budget)).rejects.toMatchObject({
      reason: "bad-shape",
    });
  });

  it("refuses a lifetime or a token that cannot be right", async () => {
    for (const bad of [
      { expires_in: 0 },
      { expires_in: 100_000 },
      { expires_in: "soon" },
      { expires_in: -5 },
      { access_token: "" },
      { access_token: "x".repeat(8193) },
    ]) {
      const { provider, budget } = setup(() => ({
        token_type: "Bearer",
        expires_in: 3599,
        access_token: TOKEN,
        ...bad,
      }));
      await expect(
        provider.token(budget),
        JSON.stringify(bad).slice(0, 40),
      ).rejects.toMatchObject({
        reason: "bad-shape",
      });
    }
  });

  it("is auth after one request when the secret is wrong, and shows neither value anywhere", async () => {
    const { provider, budget, lines } = setup();
    stub.on((_req, res) =>
      json(res, 401, {
        error: "invalid_client",
        error_description: `bad ${SECRET}`,
      }),
    );
    let caught: unknown;
    try {
      await provider.token(budget);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ConnectorError);
    const error = caught as ConnectorError;
    expect(error).toMatchObject({ reason: "auth", retryable: false });
    expect(stub.requests).toHaveLength(1);
    const everything = [
      error.message,
      error.diagnostic ?? "",
      JSON.stringify(error),
      ...lines,
    ].join("\n");
    expect(everything).not.toContain(SECRET);
    expect(everything).not.toContain(TOKEN);
  });

  it("never logs the token it was given", async () => {
    const { provider, budget, lines, runtime } = setup();
    await provider.token(budget);
    provider.invalidate();
    stub.on((_req, res) => json(res, 503, {}));
    await provider.token(budget).catch(() => undefined);
    expect(runtime.delays.length).toBeGreaterThan(0);
    expect(lines.join("\n")).not.toContain(TOKEN);
    expect(lines.join("\n")).not.toContain(SECRET);
  });

  it("asks again after invalidate and after renew", async () => {
    const { provider, budget } = setup();
    await provider.token(budget);
    provider.invalidate();
    expect(provider.hasValidToken()).toBe(false);
    await provider.token(budget);
    await provider.renew(budget);
    expect(stub.requests).toHaveLength(3);
    await expect(provider.headers(budget)).resolves.toEqual({
      Authorization: `Bearer ${TOKEN}-3`,
    });
  });
});
