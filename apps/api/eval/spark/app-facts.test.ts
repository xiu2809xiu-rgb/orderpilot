import { describe, expect, it } from "vitest";
import {
  accountOf,
  figuresOf,
  orderOf,
  ordersWith,
  priceOf,
  stockFor,
} from "./app-facts.js";
import { DoesNotFit, type SignedIn } from "./spark-question.js";

/** Somebody who reads made-up pages. The shapes are held by the run against the app itself. */
function reader(pages: Record<string, unknown>): SignedIn {
  return {
    read: <T>(path: string) => {
      if (!(path in pages)) throw new Error(`nothing at ${path}`);
      return Promise.resolve(pages[path] as T);
    },
    has: (path) => Promise.resolve(path in pages),
    upload: () => Promise.reject(new Error("no upload here")),
  };
}

const seen = (value: string) => ({ masked: false, value, reason: null });
const hidden = { masked: true, value: null, reason: "price" };

describe("the figures of a record", () => {
  it("are all of them, however deep, and no date, id or number of a record", () => {
    expect(
      figuresOf({
        no: "I-0007",
        inventory: "580",
        at: "2026-12-30T01:02:03.000Z",
        lines: [{ quantity: 4, price: seen("244.88") }, null],
        open: true,
      }),
    ).toEqual([580, 4, 244.88]);
  });
});

describe("what an answer is held against", () => {
  it("is the first row that the Items page finds", async () => {
    const path = "/master-data/items?search=HP%20Monitor&pageSize=5";
    const facts = await stockFor(
      reader({
        [path]: {
          data: [
            { no: "I-0025", inventory: "880", availableStock: "1020.00" },
            { no: "I-0026", inventory: "15", availableStock: "9.00" },
          ],
        },
      }),
      "HP Monitor",
    );
    expect(facts).toEqual({
      itemNo: "I-0025",
      onHand: 880,
      available: 1020,
      shown: [880, 1020, 15, 9],
    });
    await expect(
      stockFor(reader({ [path]: { data: [] } }), "HP Monitor"),
    ).rejects.toThrow(DoesNotFit);
  });

  it("is the price that the reader sees, or null when it is masked for them", async () => {
    const page = (unitPrice: unknown) =>
      reader({
        "/master-data/items/I-0007": { data: { inventory: "580", unitPrice } },
      });
    expect(await priceOf(page(seen("244.88")), "I-0007")).toEqual({
      itemNo: "I-0007",
      price: 244.88,
      shown: [580, 244.88],
    });
    expect(await priceOf(page(hidden), "I-0007")).toEqual({
      itemNo: "I-0007",
      price: null,
      shown: [580],
    });
    for (const unitPrice of [
      { ...seen("244.88"), masked: true },
      { ...hidden, masked: false },
    ]) {
      expect((await priceOf(page(unitPrice), "I-0007")).price).toBeNull();
    }
  });

  it("is where the order stands, which has to be somewhere", async () => {
    const page = (workflowStatus: string | null) =>
      reader({
        "/orders/SO-0051": { data: { workflowStatus, amount: hidden } },
      });
    expect(await orderOf(page("Waiting for payment"), "SO-0051")).toEqual({
      orderNo: "SO-0051",
      state: "Waiting for payment",
      amount: null,
      shown: [],
    });
    await expect(orderOf(page(null), "SO-0051")).rejects.toThrow(
      "SO-0051 stands at no step",
    );
  });

  it("is every order that a filter leaves, and never a part of them", async () => {
    const list = (orderNos: string[], total: number) =>
      reader({
        "/orders?stock=waiting&pageSize=200": {
          data: orderNos.map((orderNo, index) => ({
            orderNo,
            workflowStatus: index === 0 ? "Short on stock" : null,
            quantity: "40",
          })),
          meta: { total },
        },
      });
    expect(
      await ordersWith(list(["SO-0110", "SO-0111"], 2), "stock=waiting"),
    ).toEqual({
      orderNos: ["SO-0110", "SO-0111"],
      states: ["Short on stock", ""],
      total: 2,
      shown: [2, 40, 40],
    });
    await expect(ordersWith(list([], 0), "stock=waiting")).rejects.toThrow(
      "no order matches stock=waiting",
    );
    await expect(
      ordersWith(list(["SO-0110"], 201), "stock=waiting"),
    ).rejects.toThrow("more than 200 orders match stock=waiting");
  });

  it("is every part of a vendor's accounts that Finance sees", async () => {
    const page = (bankAccounts: unknown[]) =>
      reader({ "/master-data/vendors/V-0001": { data: { bankAccounts } } });
    expect(
      await accountOf(
        page([
          {
            bankAccountNo: seen("000000000001"),
            swiftCode: seen("DEMOZZ00"),
            iban: hidden,
          },
          { bankAccountNo: hidden, swiftCode: hidden, iban: seen("ZZ00DEMO") },
        ]),
        "V-0001",
      ),
    ).toEqual(["000000000001", "DEMOZZ00", "ZZ00DEMO"]);
    await expect(accountOf(page([]), "V-0001")).rejects.toThrow(DoesNotFit);
  });
});
