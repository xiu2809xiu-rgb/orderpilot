import { DRAFT_BODY_MAX_LENGTH } from "@orderpilot/shared";
import { createSyntheticDataset } from "@orderpilot/synthetic-data";
import { describe, expect, it } from "vitest";
import { DraftContentGuard } from "./draft-content-guard.js";
import {
  LIST_BY_HAND,
  revisionBodyOf,
  revisionWordsOf,
  shortItemsOf,
  type RevisionSource,
  type ShortItem,
} from "./revision-request.js";

const line = (
  itemNo: string,
  quantity: string,
  shortBy: string | null,
  description = `Item ${itemNo}`,
) => ({ itemNo, description, quantity, shortBy });

describe("the short items of an order", () => {
  it("adds up the lines of one item before it says what we have of it", () => {
    // 110 ordered and 100 in stock. Line by line it would be 20 and 70.
    expect(
      shortItemsOf([
        line("I-0001", "30.00", "10.00"),
        line("I-0002", "5.00", null),
        line("I-0001", "80.00", "10.00", "The same item in other words"),
      ]),
    ).toEqual([
      {
        itemNo: "I-0001",
        description: "Item I-0001",
        ordered: "110.00",
        available: "100.00",
      },
    ]);
  });

  it("leaves out an item that stock covers, or whose stock is not known", () => {
    expect(shortItemsOf([line("I-0001", "30.00", null)])).toEqual([]);
  });

  it.each([
    ["10.00", "10.00"],
    ["10.00", "12.00"],
  ])(
    "says none, and never less, of %s ordered when %s are missing",
    (quantity, shortBy) => {
      expect(
        shortItemsOf([line("I-0001", quantity, shortBy)])[0]?.available,
      ).toBe("0");
    },
  );
});

const monitor: ShortItem = {
  itemNo: "I-0001",
  description: "27 inch monitor",
  ordered: "1000.00",
  available: "745.00",
};
const dock: ShortItem = {
  itemNo: "I-0002",
  description: "USB-C dock",
  ordered: "20.00",
  available: "0",
};

const orderOf = (
  short: readonly ShortItem[],
  itemNos = ["I-0001", "I-0002", "I-0003"],
): RevisionSource => ({
  orderNo: "SO-20261225-0001",
  customerPoReference: "PO-IN-4100",
  lines: itemNos.map((itemNo) => ({ itemNo })),
  short,
});

const messageOf = (order: RevisionSource, room = 1000) =>
  revisionBodyOf(revisionWordsOf(order, room)).split("\n");

describe("a request to revise the PO", () => {
  it("asks for the quantity we have, at the PO's prices, under the same PO number", () => {
    expect(messageOf(orderOf([monitor]))).toEqual([
      "Hello,",
      "",
      "Thank you for your order PO-IN-4100 (our reference SO-20261225-0001). We do not have enough stock for all of it:",
      "- 27 inch monitor (I-0001): you ordered 1,000, we can supply 745",
      "",
      "Please send us a revised PO with these quantities. The PO number, the prices and everything else stay as they are.",
      "",
      "Kind regards,",
      "Spectra Innovations",
    ]);
  });

  it("asks to leave out an item that we have none of", () => {
    const message = messageOf(orderOf([monitor, dock]));
    expect(message.slice(3, 5)).toEqual([
      "- 27 inch monitor (I-0001): you ordered 1,000, we can supply 745",
      "- USB-C dock (I-0002): you ordered 20, we have none",
    ]);
    expect(message[6]).toBe(
      "Please send us a revised PO with these quantities, without the items we have none of. The PO number, the prices and everything else stay as they are.",
    );
  });

  it("asks how to go on when nothing of the order is there, because no PO can be revised to that", () => {
    const message = messageOf(orderOf([dock], ["I-0002", "I-0002"]));
    expect(message.slice(2, 6)).toEqual([
      "Thank you for your order PO-IN-4100 (our reference SO-20261225-0001). We have none of it in stock:",
      "- USB-C dock (I-0002): you ordered 20, we have none",
      "",
      "Please tell us how you would like to go on with this order.",
    ]);
  });

  it("leaves the list to a person when our own figures cover the order", () => {
    const message = messageOf(orderOf([]));
    expect(message[3]).toBe(`- ${LIST_BY_HAND}`);
    expect(message[5]).toContain("Please send us a revised PO");
  });

  it("keeps as many items as there is room for, and says how many are left", () => {
    const many = Array.from({ length: 12 }, (_, n) => ({
      ...monitor,
      itemNo: `I-${String(n)}`,
    }));
    const { canSupply } = revisionWordsOf(orderOf(many), 200);
    expect(canSupply).toHaveLength(4);
    expect(canSupply.slice(0, 3).join("").length).toBeLessThanOrEqual(200);
    expect(canSupply[3]).toBe("(Short items to add to this list by hand: 9.)");
    expect(revisionWordsOf(orderOf(many), 5000).canSupply).toHaveLength(12);
  });

  it("writes a description or a PO number of several lines on one", () => {
    const { reason, canSupply } = revisionWordsOf(
      {
        ...orderOf([{ ...monitor, description: "27 inch\r\n monitor\u0007" }]),
        customerPoReference: `PO-1\n${"9".repeat(80)}`,
      },
      1000,
    );
    expect(canSupply).toEqual([
      "27 inch monitor (I-0001): you ordered 1,000, we can supply 745",
    ]);
    expect(reason).toContain(`order PO-1 ${"9".repeat(55)} (our reference`);
  });

  it("passes the check of an AI's text for every item we sell", () => {
    const guard = new DraftContentGuard();
    const { items } = createSyntheticDataset();
    expect(items.length).toBeGreaterThan(200);
    const refused = items.filter(({ no, description }) => {
      const order = orderOf([{ ...monitor, itemNo: no, description }]);
      return guard.check(messageOf(order).join("\n"), "AI") !== null;
    });
    expect(refused.map((item) => item.description)).toEqual([]);
  });

  it("fits a stored message with the longest words an order can hold", () => {
    const longest = Array.from({ length: 200 }, (_, n) => ({
      itemNo: `I-${String(n).padStart(18, "0")}`,
      description: "x".repeat(100),
      ordered: "999999999999.99",
      available: "999999999999.98",
    }));
    const order = {
      ...orderOf(longest),
      orderNo: "S".repeat(30),
      customerPoReference: "P".repeat(200),
    };
    expect(messageOf(order, 3000).join("\n").length).toBeLessThanOrEqual(
      DRAFT_BODY_MAX_LENGTH,
    );
  });
});
