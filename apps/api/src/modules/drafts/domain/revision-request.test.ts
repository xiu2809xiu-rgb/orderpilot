import { DRAFT_BODY_MAX_LENGTH } from "@orderpilot/shared";
import { createSyntheticDataset } from "@orderpilot/synthetic-data";
import { describe, expect, it } from "vitest";
import { LIST_BY_HAND } from "./by-hand.js";
import { DraftContentGuard } from "./draft-content-guard.js";
import { ownWordsOf } from "./own-words.js";
import {
  quantitiesNow,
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
      "Please send us a revised PO with these quantities, under the same PO number and at the same prices.",
      "",
      "Kind regards,",
      "Spectra Innovations",
    ]);
    expect(revisionWordsOf(orderOf([monitor]), 1000).subject).toBe(
      "Please revise your order PO-IN-4100",
    );
  });

  it("asks to leave out an item that we have none of", () => {
    const message = messageOf(orderOf([monitor, dock]));
    expect(message.slice(3, 5)).toEqual([
      "- 27 inch monitor (I-0001): you ordered 1,000, we can supply 745",
      "- USB-C dock (I-0002): you ordered 20, we have none",
    ]);
    expect(message[6]).toBe(
      "Please send us a revised PO with these quantities, without the items we have none of, under the same PO number and at the same prices.",
    );
  });

  it("asks how to go on when nothing of the order is there, because no PO can be revised to that", () => {
    const order = orderOf([dock], ["I-0002", "I-0002"]);
    expect(revisionWordsOf(order, 1000).subject).toBe(
      "About your order PO-IN-4100",
    );
    expect(messageOf(order).slice(2, 6)).toEqual([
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

  it("writes a description or a PO number of several lines on one, without the marks that nobody sees", () => {
    const { reason, canSupply } = revisionWordsOf(
      {
        ...orderOf([
          { ...monitor, description: "27\u200b inch\r\n monitor\u0007" },
        ]),
        customerPoReference: `PO-1\n${"9".repeat(80)}`,
      },
      1000,
    );
    expect(canSupply).toEqual([
      "27 inch monitor (I-0001): you ordered 1,000, we can supply 745",
    ]);
    expect(reason).toContain(`order PO-1 ${"9".repeat(55)} (our reference`);
  });

  it("passes the check of an AI's text for every item we sell, whatever stands beside it", () => {
    const guard = new DraftContentGuard();
    const { items } = createSyntheticDataset();
    expect(items.length).toBeGreaterThan(200);
    const sold = items.map(({ no, description }) => ({ no, description }));
    // Names of real goods that look like a bank word or a currency by themselves.
    const ordinary = [
      "Acer Swift Go 14 laptop",
      "Power bank 10000 mAh",
      "Accounting keyboard 104 keys",
      "USB to RS-232 adapter",
      "Euro 2 pin to UK plug",
    ].map((description, n) => ({ no: `900000${String(n)}00`, description }));
    const refused = [...ordinary, ...sold].filter((item, n, all) => {
      const next = all[(n + 1) % all.length] ?? item;
      const order = orderOf(
        [item, next].map(({ no, description }) => ({
          ...monitor,
          itemNo: no,
          description,
        })),
      );
      const own = ownWordsOf({
        ...order,
        customerNo: "C-0001",
        customerName: null,
        lines: order.short.map((short) => ({ ...short, quantity: "1000" })),
      });
      const message = messageOf(order).join("\n");
      return guard.check(message, "AI", own) !== null;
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

describe("whether the quantities of a message are still today's", () => {
  const written = messageOf(orderOf([monitor, dock])).join("\n");
  const today = [
    "27 inch monitor (I-0001): you ordered 1,000, we can supply 745",
    "USB-C dock (I-0002): you ordered 20, we have none",
  ];

  it("they are while every line of ours in it reads as it would now", () => {
    expect(quantitiesNow(written, [dock, monitor])).toBeNull();
    // One item more is short by now, and what the message says still holds.
    expect(
      quantitiesNow(written, [monitor, dock, { ...dock, itemNo: "I-0003" }]),
    ).toBeNull();
  });

  it("they are when a person wrapped a line or wrote around it", () => {
    const edited = written
      .replace(" we can", "\n  we can")
      .replace("Hello", "Hi");
    expect(quantitiesNow(edited, [monitor, dock])).toBeNull();
  });

  it.each([
    ["our stock moved", { available: "744.00" }],
    ["our stock is a tenth of it", { available: "74.00" }],
    ["the PO was revised", { ordered: "900.00" }],
  ])("they are not once %s, and the lines of now are said", (_, change) => {
    const lines = quantitiesNow(written, [{ ...monitor, ...change }, dock]);
    expect(lines).toHaveLength(2);
    expect(lines?.[0]).not.toBe(today[0]);
    expect(lines?.[1]).toBe(today[1]);
  });

  it("they are not for an item that our stock covers by now", () => {
    expect(quantitiesNow(written, [monitor])).toEqual([today[0]]);
    expect(quantitiesNow(written, [])).toEqual([]);
  });

  it("they are not after a person changed one, which is theirs to do", () => {
    const edited = written.replace("supply 745", "supply 700");
    expect(quantitiesNow(edited, [monitor, dock])).toEqual(today);
  });

  it("nothing is said of a message without a line of ours", () => {
    expect(quantitiesNow(messageOf(orderOf([])).join("\n"), [])).toBeNull();
    expect(
      quantitiesNow("Hello, we have 5 of them.", [monitor, dock]),
    ).toBeNull();
  });
});
