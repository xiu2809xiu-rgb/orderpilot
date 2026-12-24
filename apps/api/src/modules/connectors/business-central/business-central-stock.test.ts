import { describe, expect, it } from "vitest";
import { ConnectorError } from "../domain/system-connector.js";
import type {
  ItemWire,
  PurchaseLineWire,
  SalesLineWire,
} from "./business-central-mapping.js";
import { stockLevelsOf } from "./business-central-stock.js";

const item = (number: string, inventory: number): ItemWire => ({
  number,
  displayName: "x",
  itemCategoryCode: "NETWORKING",
  baseUnitOfMeasure: { code: "PCS" },
  unitPrice: 1,
  unitCost: 1,
  inventory,
  partNumber: "p",
  brand: "b",
  vendorNumber: "v",
  vendorItemNumber: "vi",
});

const sales = (
  documentId: string,
  itemNo: string,
  quantity: number,
  shippedQuantity: number,
  lineType = "Item",
): SalesLineWire => ({
  documentId,
  lineType,
  lineObjectNumber: itemNo,
  quantity,
  shippedQuantity,
});

const purchase = (
  itemNo: string,
  quantity: number,
  receivedQuantity: number,
  lineType = "Item",
): PurchaseLineWire => ({
  lineType,
  lineObjectNumber: itemNo,
  quantity,
  receivedQuantity,
});

const orders = [
  { id: "O1", status: "Open" },
  { id: "O2", status: "Draft" },
  { id: "O3", status: "In Review" },
];

describe("stockLevelsOf", () => {
  it("sums open sales lines of Draft and Open orders only, per item, in card order", () => {
    const result = stockLevelsOf({
      items: [item("B", 5), item("A", 7), item("C", 1)],
      salesOrders: orders,
      salesLines: [
        sales("O1", "A", 10, 4),
        sales("O2", "A", 3, 0),
        sales("O3", "A", 100, 0),
        sales("O1", "B", 2, 0),
      ],
      purchaseLines: [],
    });
    expect(result.map((r) => r.itemNo)).toEqual(["B", "A", "C"]);
    expect(result.map((r) => r.qtyOnSalesOrder)).toEqual(["2", "9", "0"]);
  });

  it("ignores a line that is not an Item line, even when it is on an open order", () => {
    const result = stockLevelsOf({
      items: [item("A", 0)],
      salesOrders: orders,
      salesLines: [sales("O1", "A", 5, 0, "Comment"), sales("O1", "A", 2, 0)],
      purchaseLines: [purchase("A", 9, 0, "G/L Account")],
    });
    expect(result[0]).toMatchObject({
      qtyOnSalesOrder: "2",
      qtyOnPurchOrder: "0",
    });
  });

  it("floors an over-shipped line at zero and ignores a line of an unknown order", () => {
    const result = stockLevelsOf({
      items: [item("A", 0)],
      salesOrders: orders,
      salesLines: [
        sales("O1", "A", 3, 5),
        sales("O1", "A", 4, 1),
        sales("GONE", "A", 50, 0),
      ],
      purchaseLines: [],
    });
    expect(result[0]?.qtyOnSalesOrder).toBe("3");
  });

  it("sums what is still to arrive on every Item purchase line", () => {
    const result = stockLevelsOf({
      items: [item("A", 0), item("B", 0)],
      salesOrders: [],
      salesLines: [],
      purchaseLines: [
        purchase("A", 10, 4),
        purchase("A", 5, 0),
        purchase("B", 2, 2),
      ],
    });
    expect(result.map((r) => r.qtyOnPurchOrder)).toEqual(["11", "0"]);
  });

  it("keeps decimals exact and writes them without trailing zeros", () => {
    const result = stockLevelsOf({
      items: [item("A", 2.5)],
      salesOrders: orders,
      salesLines: [sales("O1", "A", 0.1, 0), sales("O1", "A", 0.2, 0)],
      purchaseLines: [],
    });
    expect(result[0]).toMatchObject({
      inventory: "2.5",
      qtyOnSalesOrder: "0.3",
    });
  });

  it("refuses a quantity that cannot be a decimal", () => {
    expect(() =>
      stockLevelsOf({
        items: [item("A", 0)],
        salesOrders: orders,
        salesLines: [sales("O1", "A", Number.NaN, 0)],
        purchaseLines: [],
      }),
    ).toThrow(ConnectorError);
  });
});
