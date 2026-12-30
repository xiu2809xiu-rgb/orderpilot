import { describe, expect, it } from "vitest";
import {
  countryNameOf,
  customerSearchFields,
  found,
  itemSearchFields,
  type SearchFields,
} from "./search.js";

const matches = (search: string | undefined, fields: SearchFields): boolean =>
  found([fields], search, (one) => one).length === 1;

const item = {
  no: "I-0001",
  description: "Dell Notebook 14-inch",
  partNumber: "210-ZZ0001",
  brand: "Dell",
  category: "PCS",
  baseUnitOfMeasure: "PCS",
  unitPrice: "1.00",
  unitCost: "1.00",
  inventory: "1",
  qtyOnSalesOrder: "0",
  qtyOnPurchOrder: "0",
  vendorNo: "V-0001",
  vendorItemNo: "DEL-0100",
} as const;

const customer = {
  no: "C-1042",
  name: "Colombo Digital Traders",
  countryRegionCode: "LK",
  currencyCode: "USD",
  paymentTermsCode: "30 DAYS",
  addressLine1: "",
  addressLine2: "",
  city: "",
  state: "",
  postalCode: "",
  taxRegistrationNumber: "",
  creditLimitLcy: "0.00",
  balanceLcy: "0.00",
} as const;

describe("what a search looks in", () => {
  it("finds an item by its vendor's number, its name and its own number for it", () => {
    const fields = itemSearchFields(item, "Halvorn Components Ltd");
    expect(matches("halvorn", fields)).toBe(true);
    expect(matches("V-0001", fields)).toBe(true);
    expect(matches("DEL-0100", fields)).toBe(true);
    expect(matches("Pelagia", fields)).toBe(false);
  });

  it("still finds an item by number, description and part number", () => {
    const fields = itemSearchFields(item, "Halvorn Components Ltd");
    for (const search of ["i-0001", "notebook 14", "210-zz0001"]) {
      expect(matches(search, fields)).toBe(true);
    }
  });

  it("finds a customer by its country's name and by its code", () => {
    const fields = customerSearchFields(customer);
    expect(matches("Sri Lanka", fields)).toBe(true);
    expect(matches("lk", fields)).toBe(true);
    expect(matches("India", fields)).toBe(false);
  });

  it("finds a code only whole, so that a short search is not noise", () => {
    const fields = { text: ["Zeta Works"], codes: ["LK"] };
    expect(matches("lk", fields)).toBe(true);
    expect(matches("l", fields)).toBe(false);
  });

  it("matches everything when the search is empty or blank", () => {
    expect(matches(undefined, { text: [] })).toBe(true);
    expect(matches("   ", { text: ["x"] })).toBe(true);
  });

  it("names a country, and gives back a code it does not know", () => {
    expect(countryNameOf("LK")).toBe("Sri Lanka");
    expect(countryNameOf("not a code")).toBe("not a code");
  });
});

describe("the rows that a search finds", () => {
  const STOCK = [
    "I-0025 HP Monitor 24-inch, DEL-0124",
    "I-0004 Dell Monitor 24-inch",
    "I-0022 HP Notebook 14-inch",
    "I-0218 TP-Link Switch 24-Port",
    "I-0244 Cudy Switch 8-Port",
    "I-0031 Laptop Battery HP",
    "I-0027 HP Wireless Mouse",
    "I-0030 HP Mini PC",
    "I-0260 Cable Box, Pro Series",
    "I-0261 HDMI Cables, 3 pieces",
    "I-0262 Boom Microphone",
    "I-0263 USB Hub",
    "I-0264 Huawei Router",
  ];
  const search = (words: string): readonly string[] =>
    found(STOCK, words, (text) => ({ text: [text] })).map((row) =>
      row.slice(0, 6),
    );

  it("have what was typed in one piece, whenever a row has", () => {
    // Other rows have "hp" and "monitor" too, and only this one has them side by side.
    expect(search("hp monitor")).toEqual(["I-0025"]);
    expect(search("24-inch")).toEqual(["I-0025", "I-0004"]);
    // The row with the plural is what was typed, so no singular is looked for beside it.
    expect(search("cables")).toEqual(["I-0261"]);
    expect(search("0244")).toEqual(["I-0244"]);
  });

  it("have every word, in any order, when none has them in one piece", () => {
    expect(search("monitor  HP")).toEqual(["I-0025"]);
    expect(search("hp 24 inch")).toEqual(["I-0025"]);
    expect(search("inch hp")).toEqual(["I-0025", "I-0022"]);
    expect(search("hp printer")).toEqual([]);
    // The marks around a word are not a part of it.
    expect(search("(I-0025), monitor")).toEqual(["I-0025"]);
  });

  it("have a word where a word begins, and not in the middle of a number", () => {
    // "24" is in the number of the other switch, which has 8 ports.
    expect(search("24 port switch")).toEqual(["I-0218"]);
    // And the number of the 24-port one ends in "8".
    expect(search("8 port")).toEqual(["I-0244"]);
  });

  it("are none for a number that nothing has, though its two halves stand in other numbers", () => {
    expect(search("I-0124")).toEqual([]);
  });

  it("have the thing itself when somebody types more than one of it", () => {
    expect(search("HP monitors")).toEqual(["I-0025"]);
    expect(search("monitors")).toEqual(["I-0025", "I-0004"]);
    expect(search("switches")).toEqual(["I-0218", "I-0244"]);
    expect(search("hp batteries")).toEqual(["I-0031"]);
    // A letter too many cut off, and these would find "Boom" and "Huawei" as well.
    expect(search("boxes")).toEqual(["I-0260"]);
    expect(search("hubs")).toEqual(["I-0263"]);
    expect(search("HP mice")).toEqual(["I-0027"]);
    expect(search("mini PCs")).toEqual(["I-0030"]);
  });

  it("have a word that only looks like a plural as it was typed", () => {
    expect(search("mouse wireless")).toEqual(["I-0027"]);
    expect(search("series pro")).toEqual(["I-0260"]);
    // Three letters are no plural: this is not a "GP" with one more of it.
    expect(found(["GP Battery"], "gps", (one) => ({ text: [one] }))).toEqual(
      [],
    );
  });

  it("may have one of the words as a code, though only the whole code", () => {
    const rows = [
      { text: ["Colombo Digital Traders"], codes: ["LK"] },
      { text: ["Digital Works"], codes: ["IN"] },
    ];
    expect(found(rows, "lk digital", (row) => row)).toEqual([rows[0]]);
    expect(found(rows, "l digital", (row) => row)).toEqual([]);
  });

  it("have a code beside the names that hold its letters", () => {
    const rows = [
      { text: ["Aegis Traders"], codes: ["SG"] },
      { text: ["Dune Works"], codes: ["AE"] },
    ];
    expect(found(rows, "ae", (row) => row)).toEqual(rows);
  });

  it("are none for marks alone that stand in no row", () => {
    expect(search("--")).toEqual([]);
    expect(search("(")).toEqual([]);
  });
});
