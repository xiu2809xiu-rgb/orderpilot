import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Secret } from "../../../common/secret.js";
import { onlyRequested } from "../domain/stock-selection.js";
import { OfflineConnector } from "../offline/offline-connector.js";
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
import {
  BusinessCentralConnector,
  NARROW_STOCK_MOST_ITEMS,
} from "./business-central-connector.js";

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

function connect(runtime: FakeRuntime = fakeRuntime()) {
  return new BusinessCentralConnector(
    {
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
    },
    { runtime, log: { warn: () => undefined } },
  );
}

const itemNo = (n: number): string => `I-${String(n).padStart(4, "0")}`;
const numbers = (count: number): string[] =>
  Array.from({ length: count }, (_, i) => itemNo(i + 1));

interface Counts {
  token: number;
  companies: number;
  data: number;
  filtered: number;
}

/** What one call sent, by kind of request. */
function countsOf(list: readonly RecordedRequest[]): Counts {
  const token = list.filter((r) => r.path.endsWith("/oauth2/v2.0/token"));
  const api = list.filter((r) => r.path.includes("/api/v2.0/"));
  const companies = api.filter((r) => r.path.endsWith("/companies"));
  const data = api.length - companies.length;
  const filtered = api.filter((r) => r.query.$filter !== undefined).length;
  return {
    token: token.length,
    companies: companies.length,
    data,
    filtered,
  };
}

async function sent<T>(work: () => Promise<T>): Promise<{
  answer: T;
  counts: Counts;
}> {
  const mark = front.requests.length;
  const answer = await work();
  return { answer, counts: countsOf(front.requests.slice(mark)) };
}

describe("the narrow stock read, through the realistic front", () => {
  it("reads three requests an item and no more", async () => {
    const { counts } = await sent(() =>
      connect().read("stockLevels", { itemNos: numbers(5) }),
    );
    expect(counts).toEqual({ token: 1, companies: 1, data: 15, filtered: 15 });
  });

  it("reads one request for an item that is not there, and its lines not at all", async () => {
    const { answer, counts } = await sent(() =>
      connect().read("stockLevels", { itemNos: ["I-9999"] }),
    );
    expect(answer).toEqual([]);
    expect(counts.data).toBe(1);
  });

  it("sends nothing for a number that cannot be one", async () => {
    const { answer, counts } = await sent(() =>
      connect().read("stockLevels", { itemNos: ["I'-1", "A".repeat(21), ""] }),
    );
    expect(answer).toEqual([]);
    expect(counts).toEqual({ token: 0, companies: 0, data: 0, filtered: 0 });
  });

  it("answers nothing and sends nothing for an empty list", async () => {
    const { answer, counts } = await sent(() =>
      connect().read("stockLevels", { itemNos: [] }),
    );
    expect(answer).toEqual([]);
    expect(counts).toEqual({ token: 0, companies: 0, data: 0, filtered: 0 });
  });

  it("answers the same strings as the whole read, for 1, 5 and 10 items", async () => {
    const heldOut = mock.dataset.orders.find((o) => o.stockShortfall !== null)
      ?.stockShortfall?.itemNo;
    const oracle = stockOracleOf(mock.dataset);
    const noPurchaseLines = mock.dataset.items.find(
      (i) => !oracle.onPurchaseOrder.has(i.no),
    )?.no;
    expect(heldOut).toBeDefined();
    expect(noPurchaseLines).toBeDefined();
    const whole = (await connect().readTogether(["items", "stockLevels"]))
      .stockLevels;
    const lists = [
      [itemNo(7)],
      [
        itemNo(1),
        heldOut ?? "",
        noPurchaseLines ?? "",
        itemNo(40),
        itemNo(299),
      ],
      [...numbers(8), heldOut ?? "", noPurchaseLines ?? ""],
    ];
    for (const list of lists) {
      const narrow = await connect().read("stockLevels", { itemNos: list });
      expect(narrow, String(list.length)).toEqual(onlyRequested(whole, list));
      expect(narrow).toHaveLength(new Set(list).size);
    }
  });

  it("answers in the order the numbers first appear, each once", async () => {
    const answer = await connect().read("stockLevels", {
      itemNos: ["I-0030", "I-0002", "I-0030", "I-9999", "I-0001"],
    });
    expect(answer.map((l) => l.itemNo)).toEqual(["I-0030", "I-0002", "I-0001"]);
  });

  it("falls back to the whole read above the ceiling and still answers in the requested order", async () => {
    expect(NARROW_STOCK_MOST_ITEMS).toBe(5);
    const wholeCounts = (await sent(() => connect().read("stockLevels")))
      .counts;
    const over = itemNo(NARROW_STOCK_MOST_ITEMS + 1);
    const list = [...numbers(NARROW_STOCK_MOST_ITEMS).reverse(), over, over];
    const { answer, counts } = await sent(() =>
      connect().read("stockLevels", { itemNos: list }),
    );
    expect(counts).toEqual(wholeCounts);
    expect(answer.map((l) => l.itemNo)).toEqual([
      ...numbers(NARROW_STOCK_MOST_ITEMS).reverse(),
      over,
    ]);
  });

  it("costs three data requests an item up to the ceiling, never more than fifteen", async () => {
    const costs: number[] = [];
    for (const count of [1, 3, NARROW_STOCK_MOST_ITEMS]) {
      const { counts } = await sent(() =>
        connect().read("stockLevels", { itemNos: numbers(count) }),
      );
      costs.push(counts.data);
    }
    expect(costs).toEqual([3, 9, 15]);
  });

  it("does not trust a tenant that ignores the filter", async () => {
    front.ignoreFilterOn("items", "salesOrderLines", "purchaseOrderLines");
    try {
      const list = ["I-0003", "I-0001"];
      const whole = (await connect().readTogether(["items", "stockLevels"]))
        .stockLevels;
      const narrow = await connect().read("stockLevels", { itemNos: list });
      expect(narrow).toEqual(onlyRequested(whole, list));
    } finally {
      front.honourAllFilters();
    }
  });

  it("keeps the one deadline and the gate: a 429 drops the rest to one request at a time", async () => {
    const adapter = connect();
    // The company is resolved on the first call, so the 429 lands on a data request.
    await adapter.read("stockLevels", { itemNos: ["I-0001"] });
    front.resetPeak();
    await adapter.read("stockLevels", { itemNos: numbers(3) });
    expect(front.peakConcurrency).toBe(2);
    front.failNext(1, 429, { "Retry-After": "1" });
    front.resetPeak();
    const answer = await adapter.read("stockLevels", { itemNos: numbers(4) });
    expect(answer).toHaveLength(4);
    expect(front.peakConcurrency).toBe(1);
  });
});

describe("the offline connector answers an itemNos read the same way", () => {
  it("has the same items in the same order, and the same figures but Qty. on Sales Order of held-out items", async () => {
    const offline = new OfflineConnector(() => mock.dataset);
    const list = ["I-0030", "I-0002", "I-0030", "I-9999", "I-0001"];
    const [got, want] = await Promise.all([
      connect().read("stockLevels", { itemNos: list }),
      offline.read("stockLevels", { itemNos: list }),
    ]);
    expect(got.map((l) => l.itemNo)).toEqual(want.map((l) => l.itemNo));
    expect(got.map((l) => l.inventory)).toEqual(want.map((l) => l.inventory));
    expect(got.map((l) => l.qtyOnPurchOrder)).toEqual(
      want.map((l) => l.qtyOnPurchOrder),
    );
    expect(await offline.read("stockLevels", { itemNos: [] }), "empty").toEqual(
      [],
    );
  });

  it("says which basis each connector's Qty. on Sales Order has", () => {
    expect(new OfflineConnector(() => mock.dataset).stockBasis).toBe(
      "net-of-held-out",
    );
    expect(connect().stockBasis).toBe("all-open-lines");
  });
});
