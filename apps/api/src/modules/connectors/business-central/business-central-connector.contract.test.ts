import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Secret } from "../../../common/secret.js";
import {
  customerRecordSchema,
  itemCardSchema,
  stockLevelRecordSchema,
  vendorBankAccountRecordSchema,
  vendorRecordSchema,
} from "../domain/records.js";
import type { ConnectorError } from "../domain/system-connector.js";
import { RECORD_KINDS } from "../domain/system-connector.js";
import {
  fakeRuntime,
  type FakeRuntime,
} from "../testing/fake-runtime.contract.js";
import {
  RealisticFront,
  type RecordedRequest,
} from "../testing/realistic-front.contract.js";
import {
  startMock,
  type StartedMock,
} from "../testing/start-mock-business-central.contract.js";
import { stockOracleOf } from "../testing/stock-oracle.contract.js";
import { BusinessCentralConnector } from "./business-central-connector.js";
import type { BusinessCentralSettings } from "./business-central-settings.js";

let mock: StartedMock;
let front: RealisticFront;

beforeAll(async () => {
  mock = await startMock();
  front = await new RealisticFront(mock.base).start();
});
afterAll(async () => {
  await front.stop();
  await mock.close();
});

const warnings: string[] = [];

function settingsFor(
  target: { apiUrl: string; tokenUrl: string },
  over: Partial<BusinessCentralSettings> = {},
): BusinessCentralSettings {
  return {
    apiUrl: target.apiUrl,
    tokenUrl: target.tokenUrl,
    scope: "https://api.businesscentral.dynamics.com/.default",
    company: "SPECTRA-MOCK",
    clientId: mock.clientId,
    clientSecret: new Secret(mock.clientSecret),
    timeoutMs: 5000,
    maxAttempts: 3,
    operationDeadlineMs: 60_000,
    maxRows: 50_000,
    cacheSeconds: 0,
    mock: true,
    ...over,
  };
}

function connect(
  over: Partial<BusinessCentralSettings> = {},
  runtime: FakeRuntime = fakeRuntime(),
) {
  const connector = new BusinessCentralConnector(settingsFor(front, over), {
    runtime,
    log: { warn: (m) => warnings.push(m) },
  });
  return { connector, runtime };
}

const since = (mark: number): RecordedRequest[] => front.requests.slice(mark);
const tokenCalls = (list: readonly RecordedRequest[]) =>
  list.filter((r) => r.path.endsWith("/oauth2/v2.0/token"));
const apiCalls = (list: readonly RecordedRequest[]) =>
  list.filter((r) => r.path.includes("/api/v2.0/"));
const to = (list: readonly RecordedRequest[], resource: string) =>
  list.filter((r) => r.path.endsWith(`)/${resource}`));
const pages = (rows: number, size: number): number =>
  Math.max(1, Math.ceil(rows / size));

describe("the adapter against the mock, through the realistic front", () => {
  it("reads every kind, with the dataset's counts and exactly the records' keys", async () => {
    const { connector } = connect();
    const { dataset } = mock;
    const schemas = {
      items: itemCardSchema,
      customers: customerRecordSchema,
      vendors: vendorRecordSchema,
      vendorBankAccounts: vendorBankAccountRecordSchema,
      stockLevels: stockLevelRecordSchema,
    } as const;
    const expected = {
      items: dataset.items.length,
      customers: dataset.customers.length,
      vendors: dataset.vendors.length,
      vendorBankAccounts: dataset.vendorBankAccounts.length,
      stockLevels: dataset.items.length,
    } as const;
    expect(expected.items).toBe(300);
    expect(expected.customers).toBe(64);
    expect(expected.vendors).toBe(12);
    for (const kind of RECORD_KINDS) {
      const records = await connector.read(kind);
      expect(records, kind).toHaveLength(expected[kind]);
      const keys = Object.keys(schemas[kind].shape).sort();
      for (const record of records) {
        expect(Object.keys(record).sort(), kind).toEqual(keys);
        for (const value of Object.values(record))
          expect(typeof value).toBe("string");
      }
    }
  });

  it("meets the front's rules, and the recorded requests prove it", async () => {
    const { connector } = connect();
    const mark = front.requests.length;
    await connector.read("vendors");
    const made = since(mark);
    const [token] = tokenCalls(made);
    expect(token?.method).toBe("POST");
    expect(token?.path).toBe(`/${front.tenant}/oauth2/v2.0/token`);
    const form = new URLSearchParams(token?.body);
    expect([...form.keys()].sort()).toEqual([
      "client_id",
      "client_secret",
      "grant_type",
      "scope",
    ]);
    expect(form.get("grant_type")).toBe("client_credentials");
    expect(form.get("scope")).toBe(
      "https://api.businesscentral.dynamics.com/.default",
    );
    expect(token?.headers.authorization).toBeUndefined();
    const api = apiCalls(made);
    expect(api.length).toBeGreaterThan(1);
    for (const call of api) {
      expect(
        call.path.startsWith(
          `/v2.0/${front.tenant}/${front.environment}/api/v2.0/`,
        ),
      ).toBe(true);
      expect(call.headers.authorization).toMatch(/^Bearer .{10,}$/);
      expect(call.headers.accept).toBe("application/json");
    }
  });

  it("sends exactly the requests the dataset makes necessary, and no more", async () => {
    const { connector } = connect();
    const oracle = stockOracleOf(mock.dataset);
    const mark = front.requests.length;
    await connector.readTogether(["items", "stockLevels"]);
    const made = since(mark);
    expect(tokenCalls(made)).toHaveLength(1);
    expect(to(made, "items")).toHaveLength(
      pages(mock.dataset.items.length, 100),
    );
    expect(made.filter((r) => r.path.endsWith("/companies"))).toHaveLength(1);
    // The headers are not read: Business Central's flowfield ignores the status.
    expect(to(made, "salesOrders")).toHaveLength(0);
    expect(to(made, "salesOrderLines")).toHaveLength(
      pages(oracle.salesItemLineCount, 100),
    );
    expect(to(made, "purchaseOrderLines")).toHaveLength(
      pages(oracle.purchaseItemLineCount, 100),
    );
    expect(made).toHaveLength(
      1 +
        1 +
        pages(300, 100) +
        pages(oracle.salesItemLineCount, 100) +
        pages(oracle.purchaseItemLineCount, 100),
    );
    for (const call of to(made, "salesOrderLines")) {
      expect(call.query.$filter).toBe("lineType eq 'Item'");
    }
  });

  it("filters a vendor's bank accounts by number, and sends nothing for a number it cannot be", async () => {
    const { connector } = connect();
    const vendorNo = mock.dataset.vendorBankAccounts[0]?.vendorNo ?? "";
    const mark = front.requests.length;
    const accounts = await connector.read("vendorBankAccounts", { vendorNo });
    const expected = mock.dataset.vendorBankAccounts.filter(
      (a) => a.vendorNo === vendorNo,
    );
    expect(accounts.map((a) => a.code)).toEqual(expected.map((a) => a.code));
    expect(to(since(mark), "vendorBankAccounts")[0]?.query.$filter).toBe(
      `vendorNumber eq '${vendorNo}'`,
    );
    const before = front.requests.length;
    await expect(
      connector.read("vendorBankAccounts", { vendorNo: "x' or '1'='1" }),
    ).resolves.toEqual([]);
    expect(front.requests).toHaveLength(before);
  });

  it("returns the same answer for readTogether of one kind as for read", async () => {
    const { connector } = connect();
    expect(await connector.readTogether(["vendors"])).toEqual({
      vendors: await connector.read("vendors"),
    });
  });
});

describe("failures", () => {
  it("is auth after one token request when the secret is wrong", async () => {
    const { connector } = connect({
      clientSecret: new Secret("not-the-secret-0000"),
    });
    const mark = front.requests.length;
    const error = await connector
      .read("vendors")
      .catch((e: unknown) => e as ConnectorError);
    expect(error).toMatchObject({ reason: "auth", retryable: false });
    expect(tokenCalls(since(mark))).toHaveLength(1);
    const everything = `${(error as Error).message}${JSON.stringify(error)}${warnings.join("\n")}`;
    expect(everything).not.toContain("not-the-secret-0000");
    expect(everything).not.toContain(mock.clientSecret);
  });

  it("is a network failure after the attempts when the mock is closed, never a hang", async () => {
    const gone = await new RealisticFront(mock.base).start();
    const target = { apiUrl: gone.apiUrl, tokenUrl: gone.tokenUrl };
    await gone.stop();
    const runtime = fakeRuntime();
    const connector = new BusinessCentralConnector(settingsFor(target), {
      runtime,
      log: { warn: () => undefined },
    });
    await expect(connector.read("vendors")).rejects.toMatchObject({
      reason: "network",
      retryable: true,
    });
    // Three attempts, so two waits between them.
    expect(runtime.delays).toHaveLength(2);
  });

  it("waits what a 429 asks, and then reads", async () => {
    const { connector, runtime } = connect();
    front.failNext(1, 429, { "Retry-After": "2" });
    await expect(connector.read("vendors")).resolves.toHaveLength(
      mock.dataset.vendors.length,
    );
    expect(runtime.delays).toContain(2000);
  });

  it("retries a token request whose connection was cut", async () => {
    const { connector } = connect();
    front.dropTokenNext();
    const mark = front.requests.length;
    await connector.read("vendors");
    expect(tokenCalls(since(mark))).toHaveLength(2);
  });

  it("is bad-shape, not retried, for an oversize answer", async () => {
    const { connector } = connect();
    front.oversize();
    const mark = front.requests.length;
    await expect(connector.read("vendors")).rejects.toMatchObject({
      reason: "bad-shape",
      retryable: false,
    });
    expect(apiCalls(since(mark))).toHaveLength(1);
  });

  it("times out the attempts that hang, and reads on the third", async () => {
    const { connector, runtime } = connect({ timeoutMs: 400 });
    front.hangNext(2);
    await expect(connector.read("vendors")).resolves.toHaveLength(
      mock.dataset.vendors.length,
    );
    expect(runtime.delays).toHaveLength(2);
  });

  it("is a timeout when every attempt hangs", async () => {
    const { connector } = connect({ timeoutMs: 300 });
    front.hangNext(3);
    await expect(connector.read("vendors")).rejects.toMatchObject({
      reason: "timeout",
    });
  });
});

describe("health", () => {
  it("is up, and a second call inside ten seconds sends nothing", async () => {
    const { connector, runtime } = connect();
    const first = await connector.health();
    expect(first).toMatchObject({
      status: "up",
      detail: "Business Central answered",
    });
    const mark = front.requests.length;
    runtime.fake.advance(9000);
    expect(await connector.health()).toEqual(first);
    expect(front.requests).toHaveLength(mark);
  });

  it("probes again after ten seconds without asking for a token while one is held", async () => {
    const { connector, runtime } = connect();
    await connector.health();
    runtime.fake.advance(11_000);
    const mark = front.requests.length;
    expect((await connector.health()).status).toBe("up");
    const made = since(mark);
    expect(made.length).toBeGreaterThan(0);
    expect(tokenCalls(made)).toHaveLength(0);
  });

  it("shares one probe between concurrent callers", async () => {
    const { connector } = connect();
    const mark = front.requests.length;
    await Promise.all([
      connector.health(),
      connector.health(),
      connector.health(),
    ]);
    expect(tokenCalls(since(mark))).toHaveLength(1);
  });

  it("is down, with a fixed phrase, for a wrong secret", async () => {
    const { connector } = connect({
      clientSecret: new Secret("not-the-secret-0000"),
    });
    const result = await connector.health();
    expect(result).toMatchObject({
      status: "down",
      detail: "The sign-in was refused",
    });
    expect(JSON.stringify(result)).not.toContain("not-the-secret-0000");
  });

  it("is down when the mock is closed, and uses one attempt", async () => {
    const gone = await new RealisticFront(mock.base).start();
    const target = { apiUrl: gone.apiUrl, tokenUrl: gone.tokenUrl };
    await gone.stop();
    const runtime = fakeRuntime();
    const connector = new BusinessCentralConnector(settingsFor(target), {
      runtime,
      log: { warn: () => undefined },
    });
    expect(await connector.health()).toMatchObject({
      status: "down",
      detail: "Business Central did not answer in time",
    });
    expect(runtime.delays).toHaveLength(0);
  });

  it("is degraded, naming the checklist, when the customers lack their custom fields", async () => {
    const gap = await new RealisticFront(mock.base).start();
    gap.rewriteRows("customers", (row) =>
      Object.fromEntries(
        Object.entries(row).filter(
          ([key]) => key !== "paymentTermsCode" && key !== "creditLimit",
        ),
      ),
    );
    const connector = new BusinessCentralConnector(settingsFor(gap), {
      runtime: fakeRuntime(),
      log: { warn: () => undefined },
    });
    expect(await connector.health()).toMatchObject({
      status: "degraded",
      detail: "A custom field is missing: see the T-2 checklist",
    });
    await expect(connector.read("customers")).rejects.toMatchObject({
      reason: "bad-shape",
      diagnostic: expect.stringContaining(
        "paymentTermsCode: invalid_type",
      ) as unknown,
    });
    await gap.stop();
  });

  it("says the company was not found by its fixed phrase", async () => {
    const { connector } = connect({ company: "NOPE" });
    expect(await connector.health()).toMatchObject({
      status: "down",
      detail: "The company was not found",
    });
  });
});

describe("the contract of the port", () => {
  it("supports the five kinds and rejects an unknown one as unsupported", async () => {
    const { connector } = connect();
    for (const kind of RECORD_KINDS)
      expect(connector.supports(kind)).toBe(true);
    expect(connector.supports("mailMessages" as never)).toBe(false);
    await expect(connector.read("mailMessages" as never)).rejects.toMatchObject(
      { reason: "unsupported" },
    );
  });

  it("is labelled Mock when told it is the mock, and plain when it is not", () => {
    expect(connect().connector.label).toBe(
      "Mock Business Central (Synthetic demo data)",
    );
    expect(connect({ mock: true }).connector.mock).toBe(true);
    const real = connect({ mock: false }).connector;
    expect(real.label).toBe("Business Central");
    expect(real.mock).toBe(false);
    expect(real.id).toBe("business-central");
  });

  it("finds the company by name, not by display name", async () => {
    const byName = await connect().connector.read("vendors");
    expect(byName.length).toBeGreaterThan(0);
    const displayName = "Spectra Innovations (Mock)";
    await expect(
      connect({ company: displayName }).connector.read("vendors"),
    ).rejects.toMatchObject({
      reason: "company-not-found",
      retryable: false,
    });
    await expect(
      connect({ company: "NOPE" }).connector.read("vendors"),
    ).rejects.toMatchObject({
      reason: "company-not-found",
    });
  });

  it("reads the company once for the life of the connector", async () => {
    const { connector } = connect();
    const mark = front.requests.length;
    await connector.read("vendors");
    await connector.read("customers");
    expect(
      since(mark).filter((r) => r.path.endsWith("/companies")),
    ).toHaveLength(1);
  });
});
