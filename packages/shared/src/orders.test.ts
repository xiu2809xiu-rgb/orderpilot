import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  DUPLICATE_ORDER_PATH,
  ORDER_PO_MAX_LENGTH,
  availableStockResponseSchema,
  createSalesOrderFields,
  createSalesOrderSchema,
  existingOrderOf,
  orderSourceOf,
  patchSalesOrderSchema,
  submitSalesOrderSchema,
  voidSalesOrderSchema,
  salesOrderDetailSchema,
  salesOrderListSchema,
  salesOrderQuerySchema,
  SHIPMENT_BEFORE_ORDER_MESSAGE,
  shipmentIsBeforeOrder,
} from "./index.js";

const amount = {
  field: "order.amount",
  classification: "internal",
  masked: false,
  value: "125.00",
  reason: null,
} as const;

const row = {
  orderNo: "SO-20261108-0001",
  source: "stored",
  captureState: "draft",
  customerNo: "C-10010",
  customerName: "Synthetic Customer 10",
  externalDocumentNo: "PO-7788",
  orderDate: "2026-11-08",
  shipmentDate: null,
  workflowStatus: null,
  workflowOwnerRole: null,
  amount,
  currencyCode: "USD",
  shortage: null,
  shortageCount: 0,
};

describe("the orders query", () => {
  it("takes the defaults and the one stock value", () => {
    const q = salesOrderQuerySchema.parse({ stock: "waiting" });
    expect(q).toMatchObject({ page: 1, pageSize: 25, stock: "waiting" });
  });
  it("refuses stock=true, a bad state, a bad date and a bad sort", () => {
    for (const bad of [
      { stock: "true" },
      { captureState: "approved" },
      { orderDateFrom: "08/11/2026" },
      { sort: "status" },
      { direction: "up" },
      { pageSize: "500" },
      { page: "0" },
      { amountFrom: "12.5.1" },
    ]) {
      expect(
        salesOrderQuerySchema.safeParse(bad).success,
        JSON.stringify(bad),
      ).toBe(false);
    }
  });
});

describe("the orders responses", () => {
  it("parses a page with no mock flag", () => {
    const page = { data: [row], meta: { page: 1, pageSize: 25, total: 1 } };
    expect(salesOrderListSchema.safeParse(page).success).toBe(true);
  });
  it("parses a detail with a masked line", () => {
    const masked = {
      field: "order.amount",
      classification: "internal",
      masked: true,
      value: null,
      reason: "price",
    };
    const detail = {
      ...row,
      prepaymentPercent: "30",
      navisionNo: null,
      version: null,
      poVersionNo: null,
      poRevision: null,
      lines: [
        {
          lineNo: 1,
          itemNo: "I-0001",
          description: "Synthetic demo item",
          quantity: "10",
          qtyToShip: "10",
          unitPrice: masked,
          lineAmount: masked,
          shortBy: null,
        },
      ],
    };
    expect(salesOrderDetailSchema.safeParse(detail).success).toBe(true);
  });
  it("refuses a detail without poVersionNo", () => {
    const detail = {
      ...row,
      prepaymentPercent: "30",
      navisionNo: null,
      version: null,
      poRevision: "open",
      lines: [],
    };
    expect(salesOrderDetailSchema.safeParse(detail).success).toBe(false);
    expect(
      salesOrderDetailSchema.safeParse({ ...detail, poVersionNo: 0 }).success,
    ).toBe(false);
    expect(
      salesOrderDetailSchema.safeParse({ ...detail, poVersionNo: 2 }).success,
    ).toBe(true);
  });
  it.each([
    ["open", true],
    ["pi-sent", true],
    ["on-hold", true],
    ["finished", true],
    [null, true],
    ["closed", false],
    [undefined, false],
  ])("takes %s as what stands in the way of a PO version: %s", (state, ok) => {
    const detail = {
      ...row,
      prepaymentPercent: "30",
      navisionNo: null,
      version: 1,
      poVersionNo: 1,
      poRevision: state,
      lines: [],
    };
    expect(salesOrderDetailSchema.safeParse(detail).success).toBe(ok);
  });
  it("refuses an unknown source", () => {
    expect(
      salesOrderListSchema.safeParse({
        data: [{ ...row, source: "imported" }],
        meta: { page: 1, pageSize: 25, total: 1 },
      }).success,
    ).toBe(false);
  });
});

const createBody = {
  customerNo: "C-10010",
  externalDocumentNo: "PO-7788",
  orderDate: "2026-11-09",
  shipmentDate: null,
  prepaymentPercent: "30",
  lines: [{ itemNo: "ITM-0001", quantity: "10", unitPrice: "12.50" }],
};

describe("the order write contract", () => {
  it("accepts a whole order", () => {
    expect(createSalesOrderSchema.safeParse(createBody).success).toBe(true);
  });
  it("refuses a zero quantity, four decimals and a three decimal price", () => {
    const withLine = (line: object) =>
      createSalesOrderSchema.safeParse({
        ...createBody,
        lines: [{ itemNo: "ITM-0001", ...line }],
      }).success;
    expect(withLine({ quantity: "0" })).toBe(false);
    expect(withLine({ quantity: "0.000" })).toBe(false);
    expect(withLine({ quantity: "1.2345" })).toBe(false);
    expect(withLine({ quantity: "1", unitPrice: "1.005" })).toBe(false);
    expect(withLine({ quantity: "0.5", unitPrice: "0" })).toBe(true);
  });
  it("holds a PO number to one shared limit: the limit passes and one more is refused", () => {
    const withPo = (externalDocumentNo: string) =>
      createSalesOrderSchema.safeParse({ ...createBody, externalDocumentNo });
    expect(ORDER_PO_MAX_LENGTH).toBe(35);
    expect(withPo("P".repeat(ORDER_PO_MAX_LENGTH)).success).toBe(true);
    expect(withPo("P".repeat(ORDER_PO_MAX_LENGTH + 1)).success).toBe(false);
    // The limit is on the trimmed text, which is what is stored.
    expect(withPo(`  ${"P".repeat(ORDER_PO_MAX_LENGTH)}  `).success).toBe(true);
  });
  it("refuses an order with no lines and a bad date", () => {
    expect(
      createSalesOrderSchema.safeParse({ ...createBody, lines: [] }).success,
    ).toBe(false);
    expect(
      createSalesOrderSchema.safeParse({ ...createBody, orderDate: "9/11" })
        .success,
    ).toBe(false);
  });
  it("refuses a shipment date before the order date, naming the field", () => {
    const result = createSalesOrderSchema.safeParse({
      ...createBody,
      orderDate: "2026-11-20",
      shipmentDate: "2020-01-01",
    });
    expect(result.success).toBe(false);
    const issue = result.error?.issues[0];
    expect(issue?.path).toEqual(["shipmentDate"]);
    expect(issue?.message).toBe(SHIPMENT_BEFORE_ORDER_MESSAGE);
  });
  it("accepts a shipment date on the order date, after it, or none", () => {
    for (const shipmentDate of ["2026-11-20", "2026-12-01", null]) {
      expect(
        createSalesOrderSchema.safeParse({
          ...createBody,
          orderDate: "2026-11-20",
          shipmentDate,
        }).success,
        String(shipmentDate),
      ).toBe(true);
    }
  });
  it("checks a patch that sends both dates, and leaves one date to the order", () => {
    expect(
      patchSalesOrderSchema.safeParse({
        version: 1,
        orderDate: "2026-11-20",
        shipmentDate: "2026-11-01",
      }).success,
    ).toBe(false);
    expect(
      patchSalesOrderSchema.safeParse({
        version: 1,
        shipmentDate: "2026-11-01",
      }).success,
    ).toBe(true);
  });
  it("answers the date question the same way for the form", () => {
    expect(shipmentIsBeforeOrder("2026-11-20", "2026-11-19")).toBe(true);
    expect(shipmentIsBeforeOrder("2026-11-20", "2026-11-20")).toBe(false);
    expect(shipmentIsBeforeOrder("2026-11-20", "")).toBe(false);
    expect(shipmentIsBeforeOrder("", "2026-11-20")).toBe(false);
  });
  it("keeps exactly the keys a patch sends", () => {
    const parsed = patchSalesOrderSchema.parse({
      version: 2,
      prepaymentPercent: "50",
    });
    expect(Object.keys(parsed).sort()).toEqual([
      "prepaymentPercent",
      "version",
    ]);
  });
  it("refuses a patch that sends only the version", () => {
    expect(patchSalesOrderSchema.safeParse({ version: 1 }).success).toBe(false);
  });
  it("needs a reason to void", () => {
    expect(
      voidSalesOrderSchema.safeParse({ version: 1, reason: "  " }).success,
    ).toBe(false);
    expect(
      voidSalesOrderSchema.safeParse({ version: 1, reason: "Typed twice" })
        .success,
    ).toBe(true);
  });
  it("accepts a version of 1 or more", () => {
    expect(submitSalesOrderSchema.parse({ version: 1 })).toEqual({
      version: 1,
    });
    expect(submitSalesOrderSchema.safeParse({ version: 7 }).success).toBe(true);
  });
  it("refuses a missing, zero, negative or fractional version", () => {
    for (const body of [{}, { version: 0 }, { version: -1 }, { version: 1.5 }])
      expect(submitSalesOrderSchema.safeParse(body).success).toBe(false);
  });
  it("writes every body and the stock answer as OpenAPI output", () => {
    for (const schema of [
      createSalesOrderSchema,
      patchSalesOrderSchema,
      voidSalesOrderSchema,
      submitSalesOrderSchema,
      availableStockResponseSchema,
    ]) {
      expect(() =>
        z.toJSONSchema(schema, { target: "openapi-3.0", io: "output" }),
      ).not.toThrow();
    }
  });
  it("reads the existing order from a 409's details", () => {
    expect(
      existingOrderOf([
        { path: "externalDocumentNo", message: "Already used" },
        { path: DUPLICATE_ORDER_PATH, message: "SO-20261109-0001" },
      ]),
    ).toBe("SO-20261109-0001");
    expect(existingOrderOf(null)).toBeNull();
    expect(existingOrderOf([{ path: "x", message: "y" }])).toBeNull();
  });
});

describe("createSalesOrderSchema with a source document", () => {
  const source = {
    id: "0197e0a0-0000-7000-8000-000000000001",
    version: 3,
    warningsChecked: ["lines_do_not_add_up"],
  };

  it("takes an optional sourceDocument and keeps the shipment rule", () => {
    expect(
      createSalesOrderSchema.safeParse({
        ...createBody,
        sourceDocument: source,
      }).success,
    ).toBe(true);
    expect(
      createSalesOrderSchema.safeParse({
        ...createBody,
        sourceDocument: source,
        orderDate: "2026-05-02",
        shipmentDate: "2026-05-01",
      }).success,
    ).toBe(false);
  });

  it("leaves the shared fields without it, so a PO revision body never grows it", () => {
    expect("sourceDocument" in createSalesOrderFields.shape).toBe(false);
  });
});

describe("orderSourceOf", () => {
  it("knows a stored order by its record number, and takes any other for a sample", () => {
    expect(orderSourceOf("SO-20261227-0001")).toBe("stored");
    for (const sample of ["SO-0001", "SO-2026", "SO-", "PO-7788", ""]) {
      expect(orderSourceOf(sample), sample).toBe("sample");
    }
  });
});
