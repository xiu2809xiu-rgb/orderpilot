import { z } from "zod";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Secret } from "../../../common/secret.js";
import type { ConnectorError } from "../domain/system-connector.js";
import { OperationBudget } from "../http/connector-runtime.js";
import { JsonHttpClient } from "../http/json-client.js";
import { fakeRuntime } from "../testing/fake-runtime.contract.js";
import { HttpStub, json } from "../testing/http-stub.contract.js";
import { TokenProvider } from "./business-central-auth.js";
import type { BusinessCentralSettings } from "./business-central-settings.js";
import {
  MOST_PAGES,
  quoteLiteral,
  readAll,
  resourceUrl,
  sameApi,
} from "./odata-pager.js";

describe("sameApi", () => {
  const api = "https://host/api/v2.0";
  const accepted = [
    "https://host:443/api/v2.0/x",
    "https://host/api/v2.0/companies(abc)/items?$skiptoken=YQ%3D%3D",
    "https://HOST/api/v2.0/x",
    "https://host/api/v2.0/x?$skiptoken=a%2Fb",
  ];
  const refused = [
    "http://host/api/v2.0/x",
    "https://host:444/api/v2.0/x",
    "https://evil.test/api/v2.0/x",
    "https://host.evil.test/api/v2.0/x",
    "https://host@evil.test/api/v2.0/x",
    "https://user:pw@host/api/v2.0/x",
    "https://host/api/v2.0/../x",
    "https://host/api/v2.0/%2e%2e/x",
    "https://host/api/v2.0//x",
    "https://host/api/v2.0\\x",
    "https://host/api/v2.0x/y",
    "https://host/api/v2.0/a%2Fb",
    "https://host/api/v2.0/a%5Cb",
    "https://host/other/x",
    "/api/v2.0/x",
    "not a url",
  ];

  it.each(accepted)("accepts %s", (link) => {
    expect(sameApi(link, api)).toBe(true);
  });

  it.each(refused)("refuses %s", (link) => {
    expect(sameApi(link, api)).toBe(false);
  });

  it("compares the port of an api written with its default", () => {
    expect(
      sameApi("https://host/api/v2.0/x", "https://host:443/api/v2.0"),
    ).toBe(true);
    expect(sameApi("http://host:80/api/v2.0/x", "http://host/api/v2.0")).toBe(
      true,
    );
  });
});

describe("resourceUrl and quoteLiteral", () => {
  it("encodes every dynamic part", () => {
    expect(resourceUrl("https://h/api/v2.0", "a b/c", "items")).toBe(
      "https://h/api/v2.0/companies(a%20b%2Fc)/items",
    );
    expect(
      resourceUrl("https://h/api/v2.0", "id", "items", "vendorNumber eq 'V-1'"),
    ).toBe(
      "https://h/api/v2.0/companies(id)/items?$filter=vendorNumber%20eq%20'V-1'",
    );
  });

  it("doubles a quote inside a literal", () => {
    expect(quoteLiteral("O'Neil")).toBe("'O''Neil'");
    expect(quoteLiteral("plain")).toBe("'plain'");
  });
});

describe("readAll", () => {
  let stub: HttpStub;
  beforeEach(async () => {
    stub = await new HttpStub().start();
  });
  afterEach(async () => {
    await stub.stop();
  });

  const row = z.object({ n: z.number() });

  function setup(o: { maxRows?: number } = {}) {
    const runtime = fakeRuntime({ random: 0 });
    const settings: BusinessCentralSettings = {
      apiUrl: `${stub.base}/api/v2.0`,
      tokenUrl: `${stub.base}/token`,
      scope: "s",
      company: "c",
      clientId: "id",
      clientSecret: new Secret("made-up-secret"),
      timeoutMs: 500,
      maxAttempts: 2,
      operationDeadlineMs: 20_000,
      maxRows: o.maxRows ?? 50_000,
      cacheSeconds: 0,
      mock: true,
    };
    const client = new JsonHttpClient(
      runtime,
      {
        connectorId: "bc",
        timeoutMs: 500,
        maxAttempts: 2,
        maxBodyBytes: 1_000_000,
      },
      { warn: () => undefined },
    );
    const budget = new OperationBudget(runtime, 60_000);
    const auth = new TokenProvider(settings, client, runtime);
    const ctx = {
      client,
      budget,
      auth,
      apiUrl: settings.apiUrl,
      maxRows: settings.maxRows,
    };
    const read = (path = "/api/v2.0/list") =>
      readAll(`${stub.base}${path}`, row, ctx);
    return { read };
  }

  /** The token endpoint, then a list of pages by path. */
  function serve(pages: Record<string, (stubBase: string) => unknown>) {
    stub.on((req, res) => {
      if (req.url === "/token") {
        return json(res, 200, {
          token_type: "Bearer",
          expires_in: 3599,
          access_token: "tok",
        });
      }
      const page = pages[req.url];
      if (page === undefined) return json(res, 404, {});
      return json(res, 200, page(stub.base));
    });
  }

  const apiRequests = () => stub.requests.filter((r) => r.url !== "/token");

  it("follows next links in order and sends the bearer on each", async () => {
    serve({
      "/api/v2.0/list": (b) => ({
        value: [{ n: 1 }, { n: 2 }],
        "@odata.nextLink": `${b}/api/v2.0/list?$skiptoken=p2`,
      }),
      "/api/v2.0/list?$skiptoken=p2": (b) => ({
        value: [{ n: 3 }],
        "@odata.nextLink": `${b}/api/v2.0/list?$skiptoken=p3`,
      }),
      "/api/v2.0/list?$skiptoken=p3": () => ({ value: [{ n: 4 }] }),
    });
    const { read } = setup();
    await expect(read()).resolves.toEqual([
      { n: 1 },
      { n: 2 },
      { n: 3 },
      { n: 4 },
    ]);
    expect(apiRequests().map((r) => r.url)).toEqual([
      "/api/v2.0/list",
      "/api/v2.0/list?$skiptoken=p2",
      "/api/v2.0/list?$skiptoken=p3",
    ]);
    for (const request of apiRequests()) {
      expect(request.headers.authorization).toBe("Bearer tok");
    }
  });

  it("sends no request, and no bearer, to a link that leaves the api", async () => {
    const other = await new HttpStub().start();
    other.on((_req, res) => json(res, 200, { value: [] }));
    serve({
      "/api/v2.0/list": () => ({
        value: [{ n: 1 }],
        "@odata.nextLink": `${other.base}/api/v2.0/list`,
      }),
    });
    const { read } = setup();
    await expect(read()).rejects.toMatchObject({
      reason: "bad-shape",
      retryable: false,
    });
    expect(other.requests).toHaveLength(0);
    await other.stop();
  });

  it("refuses a link that goes down to another path of the same host", async () => {
    serve({
      "/api/v2.0/list": (b) => ({
        value: [],
        "@odata.nextLink": `${b}/api/v2.0/../v1/list`,
      }),
    });
    const { read } = setup();
    await expect(read()).rejects.toMatchObject({ reason: "bad-shape" });
    expect(apiRequests()).toHaveLength(1);
  });

  it("stops at a link it has already followed", async () => {
    serve({
      "/api/v2.0/list": (b) => ({
        value: [{ n: 1 }],
        "@odata.nextLink": `${b}/api/v2.0/list?$skiptoken=a`,
      }),
      "/api/v2.0/list?$skiptoken=a": (b) => ({
        value: [{ n: 2 }],
        "@odata.nextLink": `${b}/api/v2.0/list`,
      }),
    });
    const { read } = setup();
    const error = await read().catch((e: unknown) => e as ConnectorError);
    expect(error).toMatchObject({
      reason: "bad-shape",
      diagnostic: "nextLink: repeated",
    });
    expect(apiRequests()).toHaveLength(2);
  });

  it("stops past the row ceiling", async () => {
    serve({
      "/api/v2.0/list": (b) => ({
        value: [{ n: 1 }, { n: 2 }, { n: 3 }],
        "@odata.nextLink": `${b}/api/v2.0/list?$skiptoken=a`,
      }),
      "/api/v2.0/list?$skiptoken=a": () => ({ value: [{ n: 4 }, { n: 5 }] }),
    });
    const { read } = setup({ maxRows: 4 });
    await expect(read()).rejects.toMatchObject({
      reason: "bad-shape",
      diagnostic: "rows: too-many",
    });
  });

  it("stops past the page ceiling", async () => {
    stub.on((req, res) => {
      if (req.url === "/token") {
        return json(res, 200, {
          token_type: "Bearer",
          expires_in: 3599,
          access_token: "tok",
        });
      }
      const at = Number(
        new URL(req.url, stub.base).searchParams.get("$skiptoken") ?? "0",
      );
      return json(res, 200, {
        value: [],
        "@odata.nextLink": `${stub.base}/api/v2.0/list?$skiptoken=${String(at + 1)}`,
      });
    });
    const { read } = setup();
    await expect(read()).rejects.toMatchObject({
      reason: "bad-shape",
      diagnostic: "pages: too-many",
    });
    expect(apiRequests()).toHaveLength(MOST_PAGES);
  });

  it("is bad-shape for a row of the wrong shape, naming the field and not the value", async () => {
    serve({
      "/api/v2.0/list": () => ({ value: [{ n: "POISON-<script>-7731" }] }),
    });
    const { read } = setup();
    const error = await read().catch((e: unknown) => e as ConnectorError);
    expect(error).toMatchObject({ reason: "bad-shape" });
    expect((error as ConnectorError).diagnostic).toBe(
      "value.*.n: invalid_type",
    );
  });
});
