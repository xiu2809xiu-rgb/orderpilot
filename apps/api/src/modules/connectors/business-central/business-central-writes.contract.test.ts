import { trace, type Tracer } from "@opentelemetry/api";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Secret } from "../../../common/secret.js";
import { CachingConnector } from "../caching-connector.js";
import { ConnectorError } from "../domain/system-connector.js";
import { WriteFailure } from "../domain/writable-connector.js";
import type { WriteResult } from "../domain/writable-connector.js";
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
import {
  issueApprovedWrite,
  type ApprovedWrite,
} from "../writes/domain/approved-write.js";
import type { WriteCommand } from "../writes/domain/write-command.js";
import { previewHashOf } from "../writes/domain/write-preview.js";
import {
  customerCreateSchema,
  purchaseLineCreateSchema,
  purchaseOrderCreateSchema,
} from "../../../../../../services/mock-business-central/src/writes.js";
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

function settingsFor(over: Partial<BusinessCentralSettings> = {}) {
  return {
    apiUrl: front.apiUrl,
    tokenUrl: front.tokenUrl,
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
  } satisfies BusinessCentralSettings;
}

function connect(
  over: Partial<BusinessCentralSettings> = {},
  runtime: FakeRuntime = fakeRuntime(),
) {
  const connector = new BusinessCentralConnector(settingsFor(over), {
    runtime,
    log: { warn: (m) => warnings.push(m) },
  });
  return { connector, runtime };
}

/** The grant the gate would have issued for this command. */
const grantFor = (command: WriteCommand): ApprovedWrite =>
  issueApprovedWrite({
    approvalId: "approval-for-the-test",
    connectorId: "business-central",
    previewHash: previewHashOf("business-central", command),
    command,
  });

const posts = (list: readonly RecordedRequest[]) =>
  list.filter((r) => r.method === "POST" && r.path.includes("/api/v2.0/"));
const since = (mark: number) => front.requests.slice(mark);

async function failureOf(work: Promise<unknown>): Promise<WriteFailure> {
  try {
    await work;
  } catch (error) {
    expect(error).toBeInstanceOf(WriteFailure);
    return error as WriteFailure;
  }
  throw new Error("expected a WriteFailure");
}

/** The mock's own door, to see what it holds and to set up what the adapter cannot. */
async function mockSession() {
  const form = new URLSearchParams({
    grant_type: "client_credentials",
    client_id: mock.clientId,
    client_secret: mock.clientSecret,
    scope: "x",
  });
  const token = (await (
    await fetch(`${mock.base}/oauth2/v2.0/token`, {
      method: "POST",
      body: form,
    })
  ).json()) as { access_token: string };
  const headers = { authorization: `Bearer ${token.access_token}` };
  const companies = (await (
    await fetch(`${mock.base}/api/v2.0/companies`, { headers })
  ).json()) as { value: { id: string }[] };
  return {
    headers,
    base: `${mock.base}/api/v2.0/companies(${companies.value[0]?.id ?? ""})`,
  };
}

async function mockRows(resource: string, filter?: string) {
  const { headers, base } = await mockSession();
  const query =
    filter === undefined ? "" : `?$filter=${encodeURIComponent(filter)}`;
  const answer = (await (
    await fetch(`${base}/${resource}${query}`, { headers })
  ).json()) as { value: Record<string, unknown>[] };
  return answer.value;
}

const customerCommand: WriteCommand = {
  operation: "customer.create",
  displayName: "Write Test Trading Pte Ltd",
  addressLine1: "1 Example Road",
  city: "Singapore",
  country: "SG",
  postalCode: "000000",
  taxRegistrationNumber: "T00000000A",
  paymentTermsCode: "30 DAYS",
  currencyCode: "USD",
};

describe("the adapter writes a customer through the front", () => {
  it("creates a customer card and reads it back, and a card read before the write is not served after it", async () => {
    const { connector, runtime } = connect();
    const cached = new CachingConnector(connector, runtime.clock, 30);
    const before = await cached.read("customers");
    expect(before).toHaveLength(mock.dataset.customers.length);
    const mark = front.requests.length;
    const result = await cached.write(grantFor(customerCommand));
    expect(result).toEqual({
      reference: { kind: "customer", number: "C-0065" },
      steps: 1,
    });
    const made = since(mark);
    expect(posts(made)).toHaveLength(1);
    expect(posts(made)[0]?.headers.authorization).toMatch(/^Bearer \S+/u);
    expect(posts(made)[0]?.headers["content-type"]).toBe("application/json");
    const after = await cached.read("customers");
    const card = after.find((c) => c.no === "C-0065");
    expect(card).toMatchObject({
      name: "Write Test Trading Pte Ltd",
      countryRegionCode: "SG",
      paymentTermsCode: "30 DAYS",
    });
    expect(after).toHaveLength(before.length + 1);
  });
});

describe("the adapter writes an order and a receipt", () => {
  const vendor = () => mock.dataset.vendors[0]?.no ?? "";
  const items = () => mock.dataset.items.slice(0, 3).map((i) => i.no);

  it("creates a purchase order with its lines", async () => {
    const { connector } = connect();
    const [a = "", b = ""] = items();
    const result: WriteResult = await connector.write(
      grantFor({
        operation: "purchase-order.create",
        vendorNo: vendor(),
        orderDate: "2026-12-01",
        lines: [
          { itemNo: a, quantity: "10", unitCost: "12.5" },
          { itemNo: b, quantity: "2.5" },
        ],
      }),
    );
    expect(result.steps).toBe(3);
    expect(result.reference?.kind).toBe("purchase-order");
    const number = result.reference?.number ?? "";
    const [order] = await mockRows("purchaseOrders", `number eq '${number}'`);
    expect(order).toMatchObject({ number, vendorNumber: vendor() });
    const lines = await mockRows(
      `purchaseOrders(${String(order?.id)})/purchaseOrderLines`,
    );
    expect(lines.map((l) => [l.lineObjectNumber, l.quantity])).toEqual([
      [a, 10],
      [b, 2.5],
    ]);
    expect(lines[0]?.directUnitCost).toBe(12.5);
  });

  it("reports a partial order when a line is refused, and sends nothing again", async () => {
    const { connector } = connect();
    const [a = "", b = ""] = items();
    const mark = front.requests.length;
    const failure = await failureOf(
      connector.write(
        grantFor({
          operation: "purchase-order.create",
          vendorNo: vendor(),
          lines: [
            { itemNo: a, quantity: "1" },
            { itemNo: b, quantity: "1" },
            { itemNo: "ZZ-0000", quantity: "1" },
          ],
        }),
      ),
    );
    expect(failure).toMatchObject({
      outcome: "partial",
      steps: 3,
      code: "BadRequest",
    });
    const number = failure.reference?.number ?? "";
    expect(number).toMatch(/^PO-\d+$/u);
    expect(
      await mockRows("purchaseOrders", `number eq '${number}'`),
    ).toHaveLength(1);
    // The header and three lines, each once.
    expect(posts(since(mark))).toHaveLength(4);
  });

  it("reports rejected for a blocked vendor and for an unknown vendor, carrying the code and not the message", async () => {
    const { connector } = connect();
    const [a = ""] = items();
    const second = mock.dataset.vendors[1]?.no ?? "";
    const [row] = await mockRows("vendors", `number eq '${second}'`);
    const { headers, base } = await mockSession();
    await fetch(`${base}/vendors(${String(row?.id)})`, {
      method: "PATCH",
      headers: {
        ...headers,
        "content-type": "application/json",
        "if-match": "*",
      },
      body: JSON.stringify({ blocked: "All" }),
    });
    for (const vendorNo of [second, "V-9999"]) {
      const failure = await failureOf(
        connector.write(
          grantFor({
            operation: "purchase-order.create",
            vendorNo,
            lines: [{ itemNo: a, quantity: "1" }],
          }),
        ),
      );
      expect(failure, vendorNo).toMatchObject({
        outcome: "rejected",
        steps: 0,
        code: "BadRequest",
      });
      expect(failure.reference).toBeNull();
      expect(failure.message).toBe("The write ended rejected");
      expect(JSON.stringify(failure)).not.toContain("blocked");
    }
  });

  it("receives an order and moves the stock and the vendor's balance, and a second receive is rejected", async () => {
    const { connector } = connect();
    const [a = ""] = items();
    const level = async () =>
      (await connector.read("stockLevels", { itemNos: [a] }))[0];
    const [balanceBefore] = await mockRows(
      "vendors",
      `number eq '${vendor()}'`,
    );
    const before = await level();
    const made = await connector.write(
      grantFor({
        operation: "purchase-order.create",
        vendorNo: vendor(),
        lines: [{ itemNo: a, quantity: "7", unitCost: "10" }],
      }),
    );
    const number = made.reference?.number ?? "";
    const onOrder = await level();
    expect(Number(onOrder?.qtyOnPurchOrder)).toBe(
      Number(before?.qtyOnPurchOrder) + 7,
    );
    const receive: WriteCommand = {
      operation: "purchase-order.receive",
      purchaseOrderNo: number,
      expected: {
        vendorNo: vendor(),
        lines: [{ itemNo: a, quantity: "7", unitCost: "10" }],
      },
    };
    const mark = front.requests.length;
    const result = await connector.write(grantFor(receive));
    expect(result).toEqual({
      reference: { kind: "purchase-order", number },
      steps: 1,
    });
    expect(posts(since(mark)).map((r) => r.path.split("/").at(-1))).toEqual([
      "Microsoft.NAV.receiveAndInvoice",
    ]);
    const after = await level();
    expect(Number(after?.qtyOnPurchOrder)).toBe(
      Number(before?.qtyOnPurchOrder),
    );
    expect(Number(after?.inventory)).toBe(Number(before?.inventory) + 7);
    const [balanceAfter] = await mockRows("vendors", `number eq '${vendor()}'`);
    expect(Number(balanceAfter?.balance)).toBeGreaterThan(
      Number(balanceBefore?.balance),
    );
    const failure = await failureOf(connector.write(grantFor(receive)));
    expect(failure).toMatchObject({
      outcome: "rejected",
      code: "order-not-found",
      steps: 0,
    });
  });

  it("refuses to receive an order that is not what the approver was shown, and sends no receipt", async () => {
    const { connector } = connect();
    const [a = "", b = ""] = items();
    const made = await connector.write(
      grantFor({
        operation: "purchase-order.create",
        vendorNo: vendor(),
        lines: [{ itemNo: a, quantity: "3", unitCost: "10" }],
      }),
    );
    const number = made.reference?.number ?? "";
    const line = { itemNo: a, quantity: "3", unitCost: "10" };
    const wrong = {
      vendor: { vendorNo: "V-0099", lines: [line] },
      quantity: { vendorNo: vendor(), lines: [{ ...line, quantity: "4" }] },
      item: { vendorNo: vendor(), lines: [{ ...line, itemNo: b }] },
      cost: { vendorNo: vendor(), lines: [{ ...line, unitCost: "9.99" }] },
      extra: {
        vendorNo: vendor(),
        lines: [line, { ...line, itemNo: b, quantity: "1" }],
      },
    };
    for (const [name, expected] of Object.entries(wrong)) {
      const mark = front.requests.length;
      const failure = await failureOf(
        connector.write(
          grantFor({
            operation: "purchase-order.receive",
            purchaseOrderNo: number,
            expected,
          }),
        ),
      );
      expect(failure, name).toMatchObject({
        outcome: "rejected",
        code: "expected-differs",
      });
      expect(posts(since(mark)), name).toHaveLength(0);
    }
    expect(
      await mockRows("purchaseOrders", `number eq '${number}'`),
    ).toHaveLength(1);
  });
});

describe("a write is never retried", () => {
  /** A connector that has already found its company, so a planned failure lands on the write. */
  async function warm(over: Partial<BusinessCentralSettings> = {}) {
    const made = connect(over);
    await made.connector.read("vendors");
    return made;
  }

  it("is unknown after exactly one request when a POST gets a 503", async () => {
    const { connector, runtime } = await warm();
    const mark = front.requests.length;
    front.failNext(1, 503);
    const failure = await failureOf(connector.write(grantFor(customerCommand)));
    expect(failure.outcome).toBe("unknown");
    expect(posts(since(mark))).toHaveLength(1);
    expect(runtime.delays).toEqual([]);
  });

  it("is unknown after one attempt and the timeout when the answer never comes", async () => {
    const { connector } = await warm({ timeoutMs: 500 });
    const mark = front.requests.length;
    front.hangNext(1);
    const failure = await failureOf(connector.write(grantFor(customerCommand)));
    expect(failure.outcome).toBe("unknown");
    expect(posts(since(mark))).toHaveLength(1);
  });

  it("reissues once after a 401 and then succeeds, and a second 401 is not-sent", async () => {
    const { connector } = await warm();
    let mark = front.requests.length;
    front.failNext(1, 401);
    const result = await connector.write(grantFor(customerCommand));
    expect(result.steps).toBe(1);
    expect(posts(since(mark))).toHaveLength(2);

    mark = front.requests.length;
    front.failNext(2, 401);
    const failure = await failureOf(connector.write(grantFor(customerCommand)));
    expect(failure.outcome).toBe("not-sent");
    expect(
      posts(since(mark)).filter((r) => r.path.endsWith("/customers")),
    ).toHaveLength(2);
  });

  // The company is remembered for good and the token is not, so the write itself can be the first to sign in.
  it("is not-sent when the token ran out and the sign-in answers 503, since no write went out", async () => {
    const { connector, runtime } = await warm({ maxAttempts: 1 });
    runtime.fake.advance(24 * 60 * 60 * 1000);
    front.failTokenNext(1, 503);
    const mark = front.requests.length;
    const failure = await failureOf(connector.write(grantFor(customerCommand)));
    expect(failure.outcome).toBe("not-sent");
    expect(posts(since(mark))).toHaveLength(0);
  });

  it("is not-sent when a 401 is followed by a sign-in that answers 503", async () => {
    const { connector } = await warm({ maxAttempts: 1 });
    front.failNext(1, 401);
    front.failTokenNext(1, 503);
    const mark = front.requests.length;
    const failure = await failureOf(connector.write(grantFor(customerCommand)));
    expect(failure.outcome).toBe("not-sent");
    expect(posts(since(mark))).toHaveLength(1);
  });

  it("is not-sent when the sign-in is refused, with no request to the API that changes anything", async () => {
    const { connector } = connect();
    front.failTokenNext(1, 400);
    const mark = front.requests.length;
    const failure = await failureOf(connector.write(grantFor(customerCommand)));
    expect(failure.outcome).toBe("not-sent");
    expect(
      posts(since(mark)).filter((r) => r.path.endsWith("/customers")),
    ).toHaveLength(0);
  });
});

describe("the adapter refuses a grant it cannot trust", () => {
  it("refuses a forged grant and a changed command, with nothing sent", async () => {
    const { connector } = connect();
    const mark = front.requests.length;
    const forged = {
      approvalId: "a",
      connectorId: "business-central",
      previewHash: previewHashOf("business-central", customerCommand),
      command: customerCommand,
    } as unknown as ApprovedWrite;
    await expect(connector.write(forged)).rejects.toMatchObject({
      constructor: ConnectorError,
      reason: "write-refused",
    });
    // Issued, but for another command than the one it carries.
    const changed = issueApprovedWrite({
      approvalId: "a",
      connectorId: "business-central",
      previewHash: previewHashOf("business-central", customerCommand),
      command: { ...customerCommand, displayName: "Edited after the approval" },
    });
    await expect(connector.write(changed)).rejects.toMatchObject({
      reason: "write-refused",
    });
    // Issued for another connector.
    const elsewhere = issueApprovedWrite({
      approvalId: "a",
      connectorId: "another",
      previewHash: previewHashOf("another", customerCommand),
      command: customerCommand,
    });
    await expect(connector.write(elsewhere)).rejects.toMatchObject({
      reason: "write-refused",
    });
    expect(since(mark)).toHaveLength(0);
  });

  it("sends no secret, token or value of the command in a log line or a span", async () => {
    // The client takes its tracer when it is built, so the spy comes first.
    const spans: string[] = [];
    const spy = vi.spyOn(trace, "getTracer").mockReturnValue({
      startSpan: (name: string) => ({
        setAttribute: (key: string, value: unknown) => {
          spans.push(`${name} ${key} ${String(value)}`);
        },
        end: () => undefined,
      }),
    } as unknown as Tracer);
    const { connector } = connect();
    spy.mockRestore();
    warnings.length = 0;
    await connector.write(grantFor(customerCommand));
    front.failNext(1, 503);
    await failureOf(connector.write(grantFor(customerCommand)));
    const bearer = [...front.requests]
      .reverse()
      .map((r) => r.headers.authorization)
      .find((h): h is string => typeof h === "string");
    expect(bearer).toBeDefined();
    const token = (bearer ?? "").replace("Bearer ", "");
    expect(spans.length).toBeGreaterThan(0);
    for (const line of [...warnings, ...spans]) {
      expect(line).not.toContain(token);
      expect(line).not.toContain(mock.clientSecret);
      expect(line).not.toContain("Write Test Trading");
    }
  });
});

describe("what the adapter sends is what the mock's own schemas accept", () => {
  it("parses every wire body with the mock's strict schemas", async () => {
    const { connector } = connect();
    const mark = front.requests.length;
    const vendorNo = mock.dataset.vendors[0]?.no ?? "";
    const itemNo = mock.dataset.items[0]?.no ?? "";
    await connector.write(grantFor(customerCommand));
    await connector.write(
      grantFor({
        operation: "purchase-order.create",
        vendorNo,
        orderDate: "2026-12-01",
        expectedReceiptDate: "2026-12-20",
        lines: [{ itemNo, quantity: "4.25", unitCost: "9.5" }],
      }),
    );
    const bodies = posts(since(mark)).map((r) => ({
      path: r.path,
      body: JSON.parse(r.body) as unknown,
    }));
    const customer = bodies.find((b) => b.path.endsWith("/customers"));
    const order = bodies.find((b) => b.path.endsWith("/purchaseOrders"));
    const line = bodies.find((b) => b.path.endsWith("/purchaseOrderLines"));
    expect(customerCreateSchema.safeParse(customer?.body).success).toBe(true);
    expect(purchaseOrderCreateSchema.safeParse(order?.body).success).toBe(true);
    expect(purchaseLineCreateSchema.safeParse(line?.body).success).toBe(true);
    expect(line?.body).toEqual({
      lineObjectNumber: itemNo,
      quantity: 4.25,
      directUnitCost: 9.5,
    });
    expect(order?.body).toEqual({
      vendorNumber: vendorNo,
      orderDate: "2026-12-01",
      expectedReceiptDate: "2026-12-20",
    });
    expect(Object.keys(customer?.body as object)).not.toContain("operation");
  });
});

describe("the extended front", () => {
  it("forwards the method, the content type and the body, and relays a 204", async () => {
    const { connector } = connect();
    const [item] = mock.dataset.items;
    const made = await connector.write(
      grantFor({
        operation: "purchase-order.create",
        vendorNo: mock.dataset.vendors[0]?.no ?? "",
        lines: [{ itemNo: item?.no ?? "", quantity: "1", unitCost: "5" }],
      }),
    );
    const number = made.reference?.number ?? "";
    const mark = front.requests.length;
    await connector.write(
      grantFor({
        operation: "purchase-order.receive",
        purchaseOrderNo: number,
        expected: {
          vendorNo: mock.dataset.vendors[0]?.no ?? "",
          lines: [{ itemNo: item?.no ?? "", quantity: "1", unitCost: "5" }],
        },
      }),
    );
    const action = posts(since(mark))[0];
    expect(action?.path.endsWith("Microsoft.NAV.receiveAndInvoice")).toBe(true);
    expect(action?.headers["content-type"]).toBe("application/json");
  });
});
