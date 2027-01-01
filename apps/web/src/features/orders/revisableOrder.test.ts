import { describe, expect, it } from "vitest";
import type {
  CreateSalesOrderBody,
  SalesOrderDetail,
} from "@orderpilot/shared";
import { describesAnew } from "./revisableOrder";
import { submittedOrder } from "./revisionTestKit";

const [STORED] = submittedOrder().lines;
if (!STORED) throw new Error("no line");

/** The order, with one line for each of these items and descriptions. */
const orderOf = (...lines: [itemNo: string, description: string][]) =>
  submittedOrder({
    lines: lines.map(([itemNo, description], index) => ({
      ...STORED,
      lineNo: index + 1,
      itemNo,
      description,
    })),
  } satisfies Partial<SalesOrderDetail>);

/** A revised PO of it, with one line for each of these. */
const poOf = (
  ...lines: [itemNo: string, description?: string][]
): CreateSalesOrderBody => ({
  customerNo: "C-0001",
  externalDocumentNo: "PO-7731",
  orderDate: "2026-11-08",
  shipmentDate: null,
  prepaymentPercent: "30.00",
  lines: lines.map(([itemNo, description]) => ({
    itemNo,
    quantity: "2",
    unitPrice: "18.40",
    ...(description === undefined ? {} : { description }),
  })),
});

describe("whether a revised PO describes an item in new words", () => {
  const order = orderOf(["I-0001", "Wireless Mouse"], ["I-0002", "Desk Lamp"]);

  it.each([
    ["the order's own words", poOf(["I-0001", "Wireless Mouse"])],
    [
      "the same words with a space around",
      poOf(["I-0001", " Wireless Mouse "]),
    ],
    ["no words", poOf(["I-0001", "  "])],
    ["nothing typed", poOf(["I-0001"])],
    ["an item that is new to the order", poOf(["I-0003", "Cable"])],
  ])("does not for %s", (_, po) => {
    expect(describesAnew(order, po)).toBe(false);
  });

  it("does for one line of several", () => {
    expect(
      describesAnew(
        order,
        poOf(["I-0001", "Wireless Mouse"], ["I-0002", "Desk Lamp, white"]),
      ),
    ).toBe(true);
  });

  it("compares with every line of the same item", () => {
    const twice = orderOf(
      ["I-0001", "Wireless Mouse"],
      ["I-0001", "Wireless Mouse, black"],
    );
    expect(
      describesAnew(twice, poOf(["I-0001", "Wireless Mouse, black"])),
    ).toBe(false);
    expect(describesAnew(twice, poOf(["I-0001", "Wireless Mouse, red"]))).toBe(
      true,
    );
  });
});
