import { z } from "zod";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ConnectorError } from "../domain/system-connector.js";
import { fakeRuntime, FakeClock } from "../testing/fake-runtime.contract.js";
import { HttpStub, json } from "../testing/http-stub.contract.js";
import { OperationBudget } from "./connector-runtime.js";
import { JsonHttpClient, type ConnectorLog } from "./json-client.js";

const okSchema = z.object({ ok: z.literal(true) });
const options = {
  connectorId: "test",
  timeoutMs: 200,
  maxAttempts: 3,
  maxBodyBytes: 5 * 1024 * 1024,
};

let stub: HttpStub;
beforeEach(async () => {
  stub = await new HttpStub().start();
});
afterEach(async () => {
  await stub.stop();
});

function setup(
  o: { random?: number; maxAttempts?: number; timeoutMs?: number } = {},
) {
  const runtime = fakeRuntime({ random: o.random ?? 0.5 });
  const lines: string[] = [];
  const log: ConnectorLog = { warn: (m) => lines.push(m) };
  const client = new JsonHttpClient(
    runtime,
    {
      ...options,
      maxAttempts: o.maxAttempts ?? options.maxAttempts,
      timeoutMs: o.timeoutMs ?? options.timeoutMs,
    },
    log,
  );
  const budget = (ms = 60_000): OperationBudget =>
    new OperationBudget(runtime, ms);
  const get = (path = "/x", extra: { budget?: OperationBudget } = {}) =>
    client.getJson(`${stub.base}${path}`, {
      headers: { Authorization: "Bearer test-token" },
      schema: okSchema,
      budget: extra.budget ?? budget(),
    });
  return { runtime, client, lines, budget, get };
}

async function failureOf(work: Promise<unknown>): Promise<ConnectorError> {
  try {
    await work;
  } catch (error) {
    expect(error).toBeInstanceOf(ConnectorError);
    return error as ConnectorError;
  }
  throw new Error("expected a ConnectorError");
}

// Never answers: the handler returns and the request stays open.
const hang = (): null => null;

describe("JsonHttpClient: timeouts and retries", () => {
  it("retries two timeouts and then succeeds, with delays inside the jitter bounds", async () => {
    const { get, runtime } = setup();
    let seen = 0;
    stub.on((_req, res) => {
      seen += 1;
      if (seen <= 2) return hang();
      return json(res, 200, { ok: true });
    });
    await expect(get()).resolves.toEqual({ ok: true });
    expect(stub.requests).toHaveLength(3);
    // random 0.5: half of 200 ms, then half of 400 ms.
    expect(runtime.delays).toEqual([100, 200]);
  });

  it("is a timeout after exactly three attempts", async () => {
    const { get } = setup();
    stub.on(hang);
    const error = await failureOf(get());
    expect(error).toMatchObject({ reason: "timeout", retryable: true });
    expect(stub.requests).toHaveLength(3);
  });

  it("retries a 503 once and then succeeds", async () => {
    const { get } = setup();
    let seen = 0;
    stub.on((_req, res) => {
      seen += 1;
      if (seen === 1) return json(res, 503, { error: "busy" });
      return json(res, 200, { ok: true });
    });
    await expect(get()).resolves.toEqual({ ok: true });
    expect(stub.requests).toHaveLength(2);
  });

  it("honours Retry-After in seconds", async () => {
    const { get, runtime } = setup({ random: 0 });
    let seen = 0;
    stub.on((_req, res) => {
      seen += 1;
      if (seen === 1) return json(res, 429, {}, { "Retry-After": "1" });
      return json(res, 200, { ok: true });
    });
    await get();
    expect(runtime.delays).toEqual([1000]);
  });

  it("honours Retry-After as a date, against the fake clock", async () => {
    const { get, runtime } = setup({ random: 0 });
    const at = new Date(runtime.fake.now().getTime() + 2000).toUTCString();
    let seen = 0;
    stub.on((_req, res) => {
      seen += 1;
      if (seen === 1) return json(res, 503, {}, { "Retry-After": at });
      return json(res, 200, { ok: true });
    });
    await get();
    expect(runtime.delays).toEqual([2000]);
  });

  it("sends one request for a 400, a 403 and a 404", async () => {
    for (const status of [400, 403, 404]) {
      const { get } = setup();
      const before = stub.requests.length;
      stub.on((_req, res) => json(res, status, { error: "no" }));
      const error = await failureOf(get());
      expect(error, String(status)).toMatchObject({
        reason: "bad-status",
        retryable: false,
      });
      expect(stub.requests.length - before, String(status)).toBe(1);
    }
  });

  it("is bad-shape, with one request, when a 200 has the wrong shape", async () => {
    const { get } = setup();
    stub.on((_req, res) => json(res, 200, { ok: "no" }));
    const error = await failureOf(get());
    expect(error).toMatchObject({ reason: "bad-shape", retryable: false });
    expect(error.diagnostic).toBe("ok: invalid_value");
    expect(stub.requests).toHaveLength(1);
  });

  it("is bad-shape for a body that is not JSON", async () => {
    const { get } = setup();
    stub.on((_req, res) => {
      res.writeHead(200).end("not json at all");
    });
    const error = await failureOf(get());
    expect(error).toMatchObject({ reason: "bad-shape" });
    expect(error.diagnostic).toBe("body: not-json");
  });

  it("treats a 302 as bad-status and follows nothing", async () => {
    const { get } = setup();
    stub.on((_req, res) => {
      res.writeHead(302, { Location: `${stub.base}/elsewhere` }).end();
    });
    const error = await failureOf(get());
    expect(error).toMatchObject({ reason: "bad-status", retryable: false });
    expect(stub.requests).toHaveLength(1);
  });

  it("refuses an address with a user name before sending anything", async () => {
    const { client, budget } = setup();
    const address = stub.base.replace("http://", "http://user:pw@");
    const error = await failureOf(
      client.getJson(address, {
        headers: {},
        schema: okSchema,
        budget: budget(),
      }),
    );
    expect(error.reason).toBe("bad-shape");
    expect(stub.requests).toHaveLength(0);
  });

  it("is a network failure after the attempts when nothing listens", async () => {
    const { get, runtime } = setup();
    const url = `${stub.base}/x`;
    await stub.stop();
    const error = await failureOf(
      new JsonHttpClient(runtime, options, { warn: () => undefined }).getJson(
        url,
        {
          headers: {},
          schema: okSchema,
          budget: new OperationBudget(runtime, 60_000),
        },
      ),
    );
    expect(error).toMatchObject({ reason: "network", retryable: true });
    expect(get).toBeDefined();
    stub = await new HttpStub().start();
  });
});

describe("JsonHttpClient: bodies", () => {
  it("is bad-shape for a 6 MiB body, and the stub sees the connection closed", async () => {
    // A roomy time limit: this case is about the size limit, not about speed.
    const { get } = setup({ timeoutMs: 8000 });
    stub.on((_req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      const chunk = Buffer.alloc(1024 * 1024, 97);
      const timer = setInterval(() => {
        if (res.destroyed) clearInterval(timer);
        else res.write(chunk);
      }, 1);
      res.on("close", () => {
        clearInterval(timer);
      });
    });
    const error = await failureOf(get());
    expect(error).toMatchObject({ reason: "bad-shape", retryable: false });
    expect(error.diagnostic).toBe("body: too-large");
    await expect
      .poll(() => stub.closedByClient, { timeout: 3000 })
      .toBeGreaterThanOrEqual(1);
    expect(stub.requests).toHaveLength(1);
  });

  it("is a timeout when the body stalls", async () => {
    const { get } = setup({ maxAttempts: 1 });
    stub.on((_req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.write('{"ok":');
    });
    const error = await failureOf(get());
    expect(error).toMatchObject({ reason: "timeout" });
  });
});

describe("JsonHttpClient: the operation deadline", () => {
  it("stops at the deadline and sends no further request", async () => {
    const clock = new FakeClock();
    let sent = 0;
    const runtime = fakeRuntime({
      clock,
      fetch: () => {
        sent += 1;
        // Each page takes 8 s on the fake clock.
        clock.advance(8000);
        return Promise.resolve(Response.json({ ok: true }));
      },
    });
    const client = new JsonHttpClient(runtime, options, {
      warn: () => undefined,
    });
    const budget = new OperationBudget(runtime, 20_000);
    const page = () =>
      client.getJson("http://127.0.0.1:1/page", {
        headers: {},
        schema: okSchema,
        budget,
      });
    await page();
    await page();
    await page();
    expect(sent).toBe(3);
    const error = await failureOf(page());
    expect(error).toMatchObject({ reason: "timeout", retryable: false });
    expect(sent).toBe(3);
  });

  it("gives an attempt no more than what is left of the deadline", async () => {
    const clock = new FakeClock();
    const runtime = fakeRuntime({
      clock,
      fetch: (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new Error("aborted"));
          });
        }),
    });
    const client = new JsonHttpClient(
      runtime,
      { ...options, timeoutMs: 30_000, maxAttempts: 1 },
      { warn: () => undefined },
    );
    // 150 ms of deadline left: the 30 s attempt limit must not be what applies.
    const budget = new OperationBudget(runtime, 150);
    const started = Date.now();
    const error = await failureOf(
      client.getJson("http://127.0.0.1:1/page", {
        headers: {},
        schema: okSchema,
        budget,
      }),
    );
    expect(error.reason).toBe("timeout");
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it("runs one request at a time after a 429, and three before", async () => {
    const run = async (first429: boolean): Promise<number> => {
      const local = await new HttpStub().start();
      let seen = 0;
      local.on((_req, res) => {
        seen += 1;
        if (first429 && seen === 1)
          return json(res, 429, {}, { "Retry-After": "0" });
        setTimeout(() => json(res, 200, { ok: true }), 40);
        return null;
      });
      const runtime = fakeRuntime({ random: 0 });
      const client = new JsonHttpClient(runtime, options, {
        warn: () => undefined,
      });
      const budget = new OperationBudget(runtime, 60_000);
      const one = () =>
        budget.gate.run(() =>
          client.getJson(`${local.base}/x`, {
            headers: {},
            schema: okSchema,
            budget,
          }),
        );
      await one().catch(() => undefined);
      local.maxInFlight = 0;
      await Promise.all(Array.from({ length: 6 }, one));
      const peak = local.maxInFlight;
      await local.stop();
      return peak;
    };
    expect(await run(false)).toBeGreaterThanOrEqual(2);
    expect(await run(true)).toBe(1);
  });
});

describe("JsonHttpClient.postForm", () => {
  const tokenSchema = z.object({ ok: z.literal(true) });

  it("retries a 503", async () => {
    const { client, budget } = setup();
    let seen = 0;
    stub.on((_req, res) => {
      seen += 1;
      if (seen === 1) return json(res, 503, {});
      return json(res, 200, { ok: true });
    });
    await client.postForm(
      `${stub.base}/token`,
      new URLSearchParams({ a: "1" }),
      {
        schema: tokenSchema,
        budget: budget(),
      },
    );
    expect(stub.requests).toHaveLength(2);
    expect(stub.requests[0]?.method).toBe("POST");
    expect(stub.requests[0]?.body).toBe("a=1");
  });

  it("does not retry a 401 or a 400, and says auth", async () => {
    for (const status of [401, 400]) {
      const { client, budget } = setup();
      const before = stub.requests.length;
      stub.on((_req, res) => json(res, status, { error: "invalid_client" }));
      const error = await failureOf(
        client.postForm(`${stub.base}/token`, new URLSearchParams(), {
          schema: tokenSchema,
          budget: budget(),
        }),
      );
      expect(error, String(status)).toMatchObject({
        reason: "auth",
        retryable: false,
      });
      expect(stub.requests.length - before).toBe(1);
    }
  });
});

describe("JsonHttpClient: sign-in again on a 401", () => {
  it("asks once for fresh headers and retries once", async () => {
    const { client, budget } = setup();
    stub.on((req, res) => {
      if (req.headers.authorization === "Bearer fresh")
        return json(res, 200, { ok: true });
      return json(res, 401, {});
    });
    let asked = 0;
    const value = await client.getJson(`${stub.base}/x`, {
      headers: { Authorization: "Bearer stale" },
      schema: okSchema,
      budget: budget(),
      onUnauthorized: () => {
        asked += 1;
        return Promise.resolve({ Authorization: "Bearer fresh" });
      },
    });
    expect(value).toEqual({ ok: true });
    expect(asked).toBe(1);
    expect(stub.requests).toHaveLength(2);
  });

  it("is auth when the second answer is a 401 too", async () => {
    const { client, budget } = setup();
    stub.on((_req, res) => json(res, 401, {}));
    const error = await failureOf(
      client.getJson(`${stub.base}/x`, {
        headers: {},
        schema: okSchema,
        budget: budget(),
        onUnauthorized: () =>
          Promise.resolve({ Authorization: "Bearer again" }),
      }),
    );
    expect(error).toMatchObject({ reason: "auth", retryable: false });
    expect(stub.requests).toHaveLength(2);
  });
});

describe("JsonHttpClient: what it logs", () => {
  it("names a reason and the attempts, and never the address", async () => {
    const { get, lines } = setup();
    stub.on(hang);
    await failureOf(get("/vendors?secret-filter=1"));
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      expect(line).not.toContain("127.0.0.1");
      expect(line).not.toContain("secret-filter");
      expect(line).not.toContain("test-token");
    }
    expect(lines.at(-1)).toBe(
      "Connector call failed: reason=timeout attempts=3",
    );
  });
});

describe("JsonHttpClient.sendJson: a write is one attempt", () => {
  const send = (
    client: JsonHttpClient,
    budget: OperationBudget,
    extra: {
      onUnauthorized?: () => Promise<Record<string, string> | null>;
    } = {},
  ) =>
    client.sendJson(
      "POST",
      `${stub.base}/orders`,
      { vendorNumber: "V-0001" },
      {
        headers: { Authorization: "Bearer t" },
        schema: okSchema,
        budget,
        ...extra,
      },
    );

  it("posts the body as JSON and returns the parsed answer", async () => {
    const { client, budget } = setup();
    stub.on((_req, res) => json(res, 201, { ok: true }));
    await expect(send(client, budget())).resolves.toEqual({ ok: true });
    const [seen] = stub.requests;
    expect(seen?.method).toBe("POST");
    expect(seen?.headers["content-type"]).toBe("application/json");
    expect(seen?.body).toBe('{"vendorNumber":"V-0001"}');
  });

  it("sends exactly one request for a 503, a 429, a 408 and a network error", async () => {
    for (const status of [503, 500, 429, 408]) {
      const { client, budget } = setup();
      const before = stub.requests.length;
      stub.on((_req, res) => json(res, status, {}));
      await failureOf(send(client, budget()));
      expect(stub.requests.length - before, String(status)).toBe(1);
    }
    const { client, budget } = setup();
    await stub.stop();
    const error = await failureOf(send(client, budget()));
    expect(error.reason).toBe("network");
    stub = await new HttpStub().start();
  });

  it("sends one request when the answer never comes, and says timeout", async () => {
    const { client, budget, runtime } = setup();
    stub.on(hang);
    const error = await failureOf(send(client, budget()));
    expect(error.reason).toBe("timeout");
    expect(stub.requests).toHaveLength(1);
    expect(runtime.delays).toEqual([]);
  });

  it("reissues once after a 401 with fresh headers, and not again", async () => {
    const { client, budget } = setup();
    stub.on((req, res) =>
      req.headers.authorization === "Bearer fresh"
        ? json(res, 201, { ok: true })
        : json(res, 401, {}),
    );
    let asked = 0;
    const onUnauthorized = () => {
      asked += 1;
      return Promise.resolve({ Authorization: "Bearer fresh" });
    };
    await expect(send(client, budget(), { onUnauthorized })).resolves.toEqual({
      ok: true,
    });
    expect(asked).toBe(1);
    expect(stub.requests).toHaveLength(2);

    stub.on((_req, res) => json(res, 401, {}));
    const before = stub.requests.length;
    const error = await failureOf(send(client, budget(), { onUnauthorized }));
    expect(error.reason).toBe("auth");
    expect(stub.requests.length - before).toBe(2);
  });

  it("accepts a 204 with no body when no schema is given", async () => {
    const { client, budget } = setup();
    stub.on((_req, res) => res.writeHead(204).end());
    await expect(
      client.sendJson(
        "POST",
        `${stub.base}/act`,
        {},
        { headers: {}, schema: null, budget: budget() },
      ),
    ).resolves.toBeUndefined();
    expect(stub.requests).toHaveLength(1);
  });

  it("keeps the error code of a 4xx answer and never its message", async () => {
    const { client, budget } = setup();
    stub.on((_req, res) =>
      json(res, 400, {
        error: {
          code: "BadRequest",
          message: "Customer Test Pte Ltd is blocked",
        },
      }),
    );
    const error = await failureOf(send(client, budget()));
    expect(error.remoteCode).toBe("BadRequest");
    expect(JSON.stringify(error)).not.toContain("Test Pte Ltd");
    expect(error.message).not.toContain("blocked");
    expect(error.diagnostic).toBe("status: 400");
  });

  it("keeps no code from a 5xx answer or from a code that is not a short word", async () => {
    const { client, budget } = setup();
    stub.on((_req, res) => json(res, 503, { error: { code: "Busy" } }));
    expect((await failureOf(send(client, budget()))).remoteCode).toBeNull();
    stub.on((_req, res) =>
      json(res, 400, { error: { code: "has a space and a long message" } }),
    );
    expect((await failureOf(send(client, budget()))).remoteCode).toBeNull();
  });

  it("is bad-shape after one request when a 2xx has the wrong shape", async () => {
    const { client, budget } = setup();
    stub.on((_req, res) => json(res, 201, { nope: 1 }));
    const error = await failureOf(send(client, budget()));
    expect(error.reason).toBe("bad-shape");
    expect(stub.requests).toHaveLength(1);
  });
});
