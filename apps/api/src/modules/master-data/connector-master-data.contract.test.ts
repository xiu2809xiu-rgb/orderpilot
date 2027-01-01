import { addDecimal, compareDecimal } from "@orderpilot/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Secret } from "../../common/secret.js";
import { BusinessCentralConnector } from "../connectors/business-central/business-central-connector.js";
import { OfflineConnector } from "../connectors/offline/offline-connector.js";
import {
  FakeClock,
  fakeRuntime,
} from "../connectors/testing/fake-runtime.contract.js";
import { RealisticFront } from "../connectors/testing/realistic-front.contract.js";
import {
  startMock,
  type StartedMock,
} from "../connectors/testing/start-mock-business-central.contract.js";
import { stockOracleOf } from "../connectors/testing/stock-oracle.contract.js";
import { ShortageCalculator } from "../orders/domain/shortage-calculator.js";
import { SampleOrderSource } from "../orders/directory/sample-order-source.js";
import { stockOutputOf } from "../spark/tools/spark-tool-results.js";
import { toldSprDirectory } from "../sprs/testing/told-spr-directory.contract.js";
import { toldStatusReader } from "../workflows/testing/told-status-reader.contract.js";
import { ConnectorMasterDataReader } from "./connector-master-data-reader.js";
import { MasterDataService } from "./master-data.service.js";
import { MockBusinessCentralMasterData } from "./mock-business-central-master-data.js";
import { StockCoverLookup } from "./stock-cover-lookup.js";
import { StockLookup } from "./stock-lookup.js";

/*
 * What the people who read Qty. on Sales Order see when the source is
 * Business Central, on one item whose order line waits on its SPR (held out).
 * Offline leaves that line out of the figure as demand under review; the
 * system of record counts it.
 */

let mock: StartedMock;
let front: RealisticFront;
let bc: { service: MasterDataService; stock: StockLookup };
let offline: { service: MasterDataService; stock: StockLookup };
let heldOutItem = "";
let heldOrderQuantity = "";

function stack(
  connector: ConstructorParameters<typeof ConnectorMasterDataReader>[0],
) {
  const reader = new ConnectorMasterDataReader(
    connector,
    new MockBusinessCentralMasterData(() => mock.dataset),
  );
  const clock = new FakeClock(Date.parse(`${mock.dataset.asOf}T04:00:00.000Z`));
  return {
    service: new MasterDataService(
      reader,
      new SampleOrderSource(() => mock.dataset),
      clock,
      toldStatusReader().reader,
      toldSprDirectory(() => mock.dataset).directory,
      new StockCoverLookup(reader, clock),
    ),
    stock: new StockLookup(reader),
  };
}

beforeAll(async () => {
  mock = await startMock();
  front = await new RealisticFront(mock.base).start();
  bc = stack(
    new BusinessCentralConnector(
      {
        apiUrl: front.apiUrl,
        tokenUrl: front.tokenUrl,
        scope: "https://api.businesscentral.dynamics.com/.default",
        company: "SPECTRA-MOCK",
        clientId: mock.clientId,
        clientSecret: new Secret(mock.clientSecret),
        timeoutMs: 5000,
        maxAttempts: 2,
        operationDeadlineMs: 60_000,
        maxRows: 50_000,
        cacheSeconds: 0,
        mock: true,
      },
      { runtime: fakeRuntime(), log: { warn: () => undefined } },
    ),
  );
  offline = stack(new OfflineConnector(() => mock.dataset));
  // A short order that waits on its SPR: its line is the demand under review.
  const held = mock.dataset.orders.find(
    (order) =>
      order.sampleScreenState === "sample-short-stock" &&
      order.header.navisionStatus === "Open",
  );
  if (!held?.stockShortfall)
    throw new Error("the seed has no held-out line on an Open order");
  heldOutItem = held.stockShortfall.itemNo;
  heldOrderQuantity = held.stockShortfall.ordered;
});
afterAll(async () => {
  await front.stop();
  await mock.close();
});

const rowOf = async (stack: typeof bc, no: string) => {
  const page = await stack.service.listItems(
    { page: 1, pageSize: 20, search: no },
    "SUPPORT",
  );
  const row = page.items.find((item) => item.no === no);
  if (!row) throw new Error(`no row for ${no}`);
  return row;
};

describe("a held-out item in Business Central mode", () => {
  it("shows the larger Qty. on Sales Order and the smaller available stock on the item row", async () => {
    const [fromBc, fromOffline] = await Promise.all([
      rowOf(bc, heldOutItem),
      rowOf(offline, heldOutItem),
    ]);
    const expected = String(
      stockOracleOf(mock.dataset).onSalesOrder.get(heldOutItem) ?? 0,
    );
    expect(fromBc.qtyOnSalesOrder).toBe(expected);
    expect(
      compareDecimal(fromBc.qtyOnSalesOrder, fromOffline.qtyOnSalesOrder),
    ).toBe(1);
    expect(
      compareDecimal(fromBc.availableStock, fromOffline.availableStock),
    ).toBe(-1);
    // Inventory and what is on order do not move: only the demand does.
    expect(fromBc.inventory).toBe(fromOffline.inventory);
    expect(fromBc.qtyOnPurchOrder).toBe(fromOffline.qtyOnPurchOrder);
  });

  it("no longer has the listed lines equal the figure: it is listed plus held out", async () => {
    const detail = await bc.service.item(heldOutItem, "SUPPORT");
    const before = await offline.service.item(heldOutItem, "SUPPORT");
    const { listed, heldOut } = detail.salesOrderBreakdown;
    // Offline the figure is the listed lines, and the held line is shown apart.
    expect(
      compareDecimal(before.salesOrderBreakdown.listed, before.qtyOnSalesOrder),
    ).toBe(0);
    expect(compareDecimal(heldOut, "0")).toBe(1);
    // In Business Central mode the held line is in the figure too.
    expect(compareDecimal(listed, detail.qtyOnSalesOrder)).not.toBe(0);
    expect(
      compareDecimal(addDecimal(listed, heldOut), detail.qtyOnSalesOrder),
    ).toBe(0);
  });

  it("MasterDataService marks held-out lines as counted exactly when the source counts them (a parity test against the mock, not proof about a real tenant)", async () => {
    const [counted, notCounted] = await Promise.all([
      bc.service.item(heldOutItem, "SUPPORT"),
      offline.service.item(heldOutItem, "SUPPORT"),
    ]);
    expect(counted.salesOrderBreakdown.heldOutCounted).toBe(true);
    expect(notCounted.salesOrderBreakdown.heldOutCounted).toBe(false);
    // Where it is true the two parts add up to the figure; where it is false the listed part alone is the figure.
    expect(
      compareDecimal(
        addDecimal(
          counted.salesOrderBreakdown.listed,
          counted.salesOrderBreakdown.heldOut,
        ),
        counted.qtyOnSalesOrder,
      ),
    ).toBe(0);
    expect(
      compareDecimal(
        notCounted.salesOrderBreakdown.listed,
        notCounted.qtyOnSalesOrder,
      ),
    ).toBe(0);
  });

  it("takes the order lines and the shortfall panel from the synthetic orders, so the panel's own available stock differs from the row's", async () => {
    const detail = await bc.service.item(heldOutItem, "SUPPORT");
    const line = detail.orderLines.find((l) => l.heldOut);
    expect(line?.shortfall?.state).toBe("waiting");
    expect(
      compareDecimal(
        line?.shortfall?.availableStock ?? "0",
        detail.availableStock,
      ),
    ).not.toBe(0);
    expect(line?.shortfall?.ordered).toBe(heldOrderQuantity);
  });

  it("stays short: the held line already wanted more than was available, and available only fell", async () => {
    const [fromBc, fromOffline] = await Promise.all([
      rowOf(bc, heldOutItem),
      rowOf(offline, heldOutItem),
    ]);
    expect(fromOffline.availability).toBe("short");
    expect(fromBc.availability).toBe("short");
  });

  it("judges an order form against the lower figure, and the shortfall grows by the held quantity", async () => {
    const [fromBc, fromOffline] = await Promise.all([
      bc.stock.availableStockOf([heldOutItem]),
      offline.stock.availableStockOf([heldOutItem]),
    ]);
    const row = await rowOf(bc, heldOutItem);
    expect(fromBc.get(heldOutItem)).toBe(row.availableStock);
    const lines = [
      {
        lineNo: 1,
        itemNo: heldOutItem,
        description: "",
        quantity: heldOrderQuantity,
        unitPrice: "1.00",
        qtyToShip: heldOrderQuantity,
      },
    ];
    const shortBc = new ShortageCalculator(fromBc).of(lines)[0];
    const shortOffline = new ShortageCalculator(fromOffline).of(lines)[0];
    expect(shortBc).toBeDefined();
    expect(
      compareDecimal(shortBc?.shortBy ?? "0", shortOffline?.shortBy ?? "0"),
    ).toBe(1);
  });

  it("gives Spark's check_stock the same larger figure", async () => {
    const page = await bc.service.listItems(
      { page: 1, pageSize: 5, search: heldOutItem },
      "SUPPORT",
    );
    const output = stockOutputOf(page).result;
    if (!output.found) throw new Error("expected a match");
    const item = output.items.find((i) => i.itemNo === heldOutItem);
    const row = await rowOf(bc, heldOutItem);
    expect(item?.onSalesOrders).toBe(row.qtyOnSalesOrder);
    expect(item?.available).toBe(row.availableStock);
  });
});
