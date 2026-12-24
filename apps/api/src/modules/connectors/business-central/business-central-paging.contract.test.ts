import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Secret } from "../../../common/secret.js";
import { fakeRuntime } from "../testing/fake-runtime.contract.js";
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

const PAGE = 7;
let mock: StartedMock;
let front: RealisticFront;

function connectorNew(): BusinessCentralConnector {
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
      mock: true,
    },
    { runtime: fakeRuntime(), log: { warn: () => undefined } },
  );
}

beforeAll(async () => {
  mock = await startMock({ pageSize: PAGE });
  front = await new RealisticFront(mock.base).start();
});
afterAll(async () => {
  await front.stop();
  await mock.close();
});

const to = (list: readonly RecordedRequest[], resource: string) =>
  list.filter((r) => r.path.endsWith(`)/${resource}`));
const pages = (rows: number): number => Math.max(1, Math.ceil(rows / PAGE));

describe("paging at seven rows a page, with skiptoken links", () => {
  it("reads 300 items in 43 pages, each once and in order", async () => {
    const mark = front.requests.length;
    const items = await connectorNew().read("items");
    expect(items.map((i) => i.no)).toEqual(mock.dataset.items.map((i) => i.no));
    const made = to(front.requests.slice(mark), "items");
    expect(made).toHaveLength(43);
    expect(pages(300)).toBe(43);
    const tokens = made.map((r) => r.query.$skiptoken);
    expect(tokens[0]).toBeUndefined();
    expect(
      tokens.slice(1).every((t) => typeof t === "string" && t.length > 0),
    ).toBe(true);
    expect(new Set(tokens).size).toBe(43);
    // The links are opaque and in the order the mock paged them.
    const skips = tokens.slice(1).map(
      (t) =>
        (
          JSON.parse(Buffer.from(t ?? "", "base64url").toString()) as {
            skip: number;
          }
        ).skip,
    );
    expect(skips).toEqual(Array.from({ length: 42 }, (_, i) => (i + 1) * PAGE));
    // None of the mock's own paging query reaches the wire.
    for (const request of made) {
      expect(request.query.$skip).toBeUndefined();
    }
  });

  it("sends the same count of requests, by the formula, for items with stock", async () => {
    const oracle = stockOracleOf(mock.dataset);
    const mark = front.requests.length;
    await connectorNew().readTogether(["items", "stockLevels"]);
    const made = front.requests.slice(mark);
    // One token request, one page of companies, then the pages of each resource.
    const expected =
      2 +
      pages(300) +
      pages(oracle.salesOrderCount) +
      pages(oracle.salesItemLineCount) +
      pages(oracle.purchaseItemLineCount);
    expect(
      made.filter((r) => r.path.endsWith("/oauth2/v2.0/token")),
    ).toHaveLength(1);
    expect(made).toHaveLength(expected);
    expect(to(made, "items")).toHaveLength(43);
  });
});
