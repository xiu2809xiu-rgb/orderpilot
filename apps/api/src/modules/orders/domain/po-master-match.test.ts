import { describe, expect, it } from "vitest";
import type {
  MasterDataCustomer,
  MasterDataItem,
} from "../../master-data/domain/master-data-reader.js";
import { normaliseKey, PoMasterMatcher } from "./po-master-match.js";

function customer(no: string, name: string): MasterDataCustomer {
  return {
    no,
    name,
    countryRegionCode: "SG",
    currencyCode: "USD",
    paymentTermsCode: "30D",
    addressLine1: "",
    addressLine2: "",
    city: "",
    state: "",
    postalCode: "",
    taxRegistrationNumber: "",
    creditLimitLcy: "0",
    balanceLcy: "0",
  };
}

function item(no: string, patch: Partial<MasterDataItem> = {}): MasterDataItem {
  return {
    no,
    description: `Synthetic item ${no}`,
    partNumber: `PN-${no}`,
    brand: "Synthetic",
    category: "NETWORKING",
    baseUnitOfMeasure: "PCS",
    unitPrice: "1.00",
    unitCost: "1.00",
    inventory: "10",
    qtyOnSalesOrder: "0",
    qtyOnPurchOrder: "0",
    vendorNo: "V-0001",
    vendorItemNo: `VN-${no}`,
    ...patch,
  };
}

const customers = [
  customer("C-0001", "Vellamar Network Stores"),
  customer("C-0002", "Vellamar Network Stores Pte"),
  customer("C-0003", "Orchid Trading"),
];

describe("PoMasterMatcher customer", () => {
  const matcher = new PoMasterMatcher(customers, []);

  it("matches on the printed number, ignoring case and spacing", () => {
    const match = matcher.customer("  c-0003 ", "Anything");
    expect(match.matchedNo).toBe("C-0003");
    expect(match.matchedOn).toBe("customer_no");
    expect(match.possibleMatches).toEqual([]);
  });

  it("never matches on a name, even an identical one, and ranks it first", () => {
    const match = matcher.customer(null, "Vellamar Network Stores");
    expect(match.matchedNo).toBeNull();
    expect(match.possibleMatches[0]).toEqual({
      no: "C-0001",
      name: "Vellamar Network Stores",
      basis: "name",
    });
  });

  it("offers a look-alike name for a number that is not there", () => {
    const match = matcher.customer("C-9999", "Orchd Trading");
    expect(match.matchedNo).toBeNull();
    expect(match.possibleMatches.map((p) => p.no)).toEqual(["C-0003"]);
  });

  it("offers nothing without a number or a name", () => {
    expect(matcher.customer(null, null).possibleMatches).toEqual([]);
  });

  it("offers at most five", () => {
    const many = Array.from({ length: 9 }, (_, i) =>
      customer(`C-10${String(i)}`, "Meridian Supply"),
    );
    const found = new PoMasterMatcher(many, []).customer(
      null,
      "Meridian Supply",
    );
    expect(found.possibleMatches).toHaveLength(5);
  });
});

describe("PoMasterMatcher item", () => {
  const items = [
    item("I-0001", { partNumber: "AB-100", vendorItemNo: "V-100" }),
    item("I-0002", { partNumber: "AB-200", vendorItemNo: "SHARED" }),
    item("I-0003", { partNumber: "AB-300", vendorItemNo: "SHARED" }),
    item("I-0004", { partNumber: "DUP-1", vendorItemNo: "X-4" }),
    item("I-0005", { partNumber: "DUP-1", vendorItemNo: "X-5" }),
    item("I-0006", {
      partNumber: "KEYBOARD-9000",
      description: "Mechanical keyboard, wireless",
    }),
  ];
  const matcher = new PoMasterMatcher([], items);

  it("matches the item number first", () => {
    const match = matcher.item("i-0001", "x");
    expect(match).toMatchObject({ matchedNo: "I-0001", matchedOn: "item_no" });
  });

  it("then the manufacturer part number, with inner spaces collapsed", () => {
    const match = matcher.item("ab-200", null);
    expect(match).toMatchObject({
      matchedNo: "I-0002",
      matchedOn: "part_number",
    });
    expect(normaliseKey(" AB   200 ")).toBe("ab 200");
  });

  it("then the vendor item number", () => {
    expect(matcher.item("V-100", null)).toMatchObject({
      matchedNo: "I-0001",
      matchedOn: "vendor_item_no",
    });
  });

  it("matches nothing when two items share the identifier, and offers both", () => {
    const match = matcher.item("SHARED", null);
    expect(match.matchedNo).toBeNull();
    expect(match.possibleMatches).toEqual([
      {
        no: "I-0002",
        name: "Synthetic item I-0002",
        basis: "shared_identifier",
      },
      {
        no: "I-0003",
        name: "Synthetic item I-0003",
        basis: "shared_identifier",
      },
    ]);
    expect(matcher.item("DUP-1", null).matchedNo).toBeNull();
  });

  it("offers an identifier within a slip, and never a description as a key", () => {
    const match = matcher.item("AB-1000", null);
    expect(match.matchedNo).toBeNull();
    expect(match.possibleMatches[0]).toMatchObject({
      no: "I-0001",
      basis: "identifier_slips",
    });
    const byWords = matcher.item("ZZZ-NOPE", "Mechanical keyboard wireless");
    expect(byWords.matchedNo).toBeNull();
    expect(byWords.possibleMatches).toEqual([
      {
        no: "I-0006",
        name: "Mechanical keyboard, wireless",
        basis: "description",
      },
    ]);
  });

  it("allows no slip in a short identifier", () => {
    expect(matcher.item("AB1", null).possibleMatches).toEqual([]);
  });

  it("has no match for a line with no part number", () => {
    expect(matcher.item(null, "Mechanical keyboard").matchedNo).toBeNull();
  });
});
