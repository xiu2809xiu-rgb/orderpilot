import { describe, expect, it } from "vitest";
import { describeIssues } from "../domain/describe-issues.js";
import {
  itemCardSchema,
  customerRecordSchema,
  vendorRecordSchema,
  vendorBankAccountRecordSchema,
} from "../domain/records.js";
import {
  bankAccountOf,
  bankAccountWireSchema,
  customerOf,
  customerWireSchema,
  itemCardOf,
  itemWireSchema,
  vendorOf,
  vendorWireSchema,
} from "./business-central-mapping.js";

const POISON = "POISON-<script>-7731";

const itemRow = {
  number: "ITM-0001",
  displayName: "Made-up switch",
  itemCategoryCode: "NETWORKING",
  baseUnitOfMeasure: { code: "PCS", displayName: "Pieces" },
  unitPrice: 12.5,
  unitCost: 9,
  inventory: 40,
  partNumber: "ZZ-0001",
  brand: "Brand",
  vendorNumber: "V-0001",
  vendorItemNumber: "VI-1",
  // Never leaves the parse:
  id: "00000000-0000-4000-8000-000000000001",
  email: "person@example.test",
  phoneNumber: "+65 0000 0000",
  "@mock.label": "Mock",
};

const customerRow = {
  number: "C-0001",
  displayName: "Made-up Trading",
  country: "LK",
  currencyCode: "",
  paymentTermsCode: "30 DAYS",
  addressLine1: "1 Road",
  addressLine2: "",
  city: "Colombo",
  state: "",
  postalCode: "00100",
  taxRegistrationNumber: "TAX-1",
  creditLimit: 100000,
  balance: 2500.5,
  email: "person@example.test",
  phoneNumber: "+65 0000 0000",
  id: "x",
};

describe("the Business Central mappers", () => {
  it("map an item field by field, with exactly the record's keys", () => {
    const record = itemCardOf(itemWireSchema.parse(itemRow));
    expect(Object.keys(record).sort()).toEqual(
      Object.keys(itemCardSchema.shape).sort(),
    );
    expect(record).toEqual({
      no: "ITM-0001",
      description: "Made-up switch",
      partNumber: "ZZ-0001",
      brand: "Brand",
      category: "NETWORKING",
      baseUnitOfMeasure: "PCS",
      unitPrice: "12.50",
      unitCost: "9.00",
      vendorNo: "V-0001",
      vendorItemNo: "VI-1",
    });
    expect(JSON.stringify(record)).not.toContain("person@example.test");
  });

  it("refuses an unknown category", () => {
    expect(
      itemWireSchema.safeParse({ ...itemRow, itemCategoryCode: "TOYS" })
        .success,
    ).toBe(false);
  });

  it("maps a customer, keeping a blank currency blank", () => {
    const record = customerOf(customerWireSchema.parse(customerRow));
    expect(Object.keys(record).sort()).toEqual(
      Object.keys(customerRecordSchema.shape).sort(),
    );
    expect(record.currencyCode).toBe("");
    expect(record.creditLimitLcy).toBe("100000.00");
    expect(record.balanceLcy).toBe("2500.50");
    expect(record.countryRegionCode).toBe("LK");
    expect(Object.values(record).every((v) => typeof v === "string")).toBe(
      true,
    );
  });

  it("requires a customer's two custom fields, so a tenant without them fails loudly", () => {
    for (const name of ["paymentTermsCode", "creditLimit"]) {
      const row = Object.fromEntries(
        Object.entries(customerRow).filter(([key]) => key !== name),
      );
      const result = customerWireSchema.safeParse(row);
      if (result.success) throw new Error(`${name} was not required`);
      expect(result.error.issues[0]?.path).toEqual([name]);
    }
  });

  it("maps a vendor and a bank account", () => {
    const vendor = vendorOf(
      vendorWireSchema.parse({
        number: "V-0001",
        displayName: "Vendor",
        currencyCode: "USD",
        paymentTermsCode: "PREPAID",
        balance: 10,
        email: "v@example.test",
      }),
    );
    expect(Object.keys(vendor).sort()).toEqual(
      Object.keys(vendorRecordSchema.shape).sort(),
    );
    expect(vendor.balanceLcy).toBe("10.00");
    const bank = bankAccountOf(
      bankAccountWireSchema.parse({
        code: "B1",
        name: "Made-up Bank",
        bankAccountNumber: "000111",
        swiftCode: "FAKEXX00",
        iban: "XX00FAKE0001",
        vendorId: "ignored",
      }),
    );
    expect(Object.keys(bank).sort()).toEqual(
      Object.keys(vendorBankAccountRecordSchema.shape).sort(),
    );
    expect(bank.bankAccountNo).toBe("000111");
  });

  it("gives no undefined or null value", () => {
    const all = [
      itemCardOf(itemWireSchema.parse(itemRow)),
      customerOf(customerWireSchema.parse(customerRow)),
    ];
    for (const record of all)
      for (const value of Object.values(record)) {
        expect(value).not.toBeUndefined();
        expect(value).not.toBeNull();
      }
  });

  it("names the path and the code of a poisoned value and never the value", () => {
    const result = customerWireSchema.safeParse({
      ...customerRow,
      balance: POISON,
    });
    if (result.success) throw new Error("expected a failure");
    expect(describeIssues(result.error)).toBe("balance: invalid_type");
  });
});
