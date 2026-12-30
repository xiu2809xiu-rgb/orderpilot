import { describe, expect, it } from "vitest";
import { CLASSIFIED_DOCUMENT_TYPES } from "./document-classification.js";
import {
  asksToBePaid,
  bankDetailCodeOf,
  documentPayeeDecisionBodySchema,
  documentPayeePath,
  type BankDetailKey,
} from "./document-payee.js";

const asRead = { how: "READ" } as const;
const vendor = {
  issuer: "VENDOR",
  documentVersion: 3,
  vendorNo: "V00012",
  details: { bankAccountNo: asRead, swiftCode: asRead, iban: { how: "NONE" } },
};
const accepts = (body: unknown) =>
  documentPayeeDecisionBodySchema.safeParse(body).success;

describe("which documents ask to be paid (#633)", () => {
  it("asks about a proforma invoice only, and about nothing while the type is a draft", () => {
    expect(CLASSIFIED_DOCUMENT_TYPES.filter(asksToBePaid)).toEqual([
      "PROFORMA_INVOICE",
    ]);
    expect(asksToBePaid(null)).toBe(false);
  });
});

describe("a bank detail as a person types it (#633)", () => {
  it.each<[BankDetailKey, string]>([
    ["bankAccountNo", "0000 0000 0001"],
    ["bankAccountNo", "000-000000-01"],
    ["bankAccountNo", "0000/0001"],
    ["swiftCode", "DEMOZZ00"],
    ["swiftCode", "demo zz 00 xxx"],
    ["iban", "ZZ00 DEMO 0000 0000 0000 01"],
    ["iban", "zz00demo0000000000001"],
  ])("takes %s %s, whatever its spacing and case", (key, typed) => {
    expect(bankDetailCodeOf(key, typed)).toBeNull();
  });

  it.each<[BankDetailKey, string]>([
    ["bankAccountNo", "123"],
    ["bankAccountNo", "SAVINGS"],
    ["bankAccountNo", "0000 0001 (USD)"],
    ["bankAccountNo", "0000\u202e0001"],
    ["swiftCode", "DEMOZZ0"],
    ["swiftCode", "DEMOZZ0000"],
    ["swiftCode", "0000ZZ00"],
    ["iban", "ZZ00"],
    ["iban", "00ZZDEMO00000001"],
  ])("refuses %s %s as badly formed", (key, typed) => {
    expect(bankDetailCodeOf(key, typed)).toBe("bad_format");
  });

  it("calls spaces and dashes alone blank", () => {
    expect(bankDetailCodeOf("iban", " - ")).toBe("blank");
    expect(bankDetailCodeOf("bankAccountNo", "")).toBe("blank");
  });
});

describe("the decision about who is paid (#633)", () => {
  it("takes our own paper with nothing but the version", () => {
    expect(accepts({ issuer: "OWN", documentVersion: 1 })).toBe(true);
    expect(accepts({ issuer: "OWN" })).toBe(false);
  });

  it("takes a vendor by its number, with every detail given one of three ways", () => {
    expect(accepts(vendor)).toBe(true);
    const typed = { how: "TYPED", value: "0000 0001" };
    expect(
      accepts({ ...vendor, details: { ...vendor.details, iban: typed } }),
    ).toBe(true);
    expect(accepts({ ...vendor, vendorNo: "  " })).toBe(false);
    const { iban, ...two } = vendor.details;
    expect(iban).toEqual({ how: "NONE" });
    expect(accepts({ ...vendor, details: two })).toBe(false);
  });

  it("refuses a typed detail longer than any detail, and one with no value", () => {
    const with_ = (value: unknown) =>
      accepts({
        ...vendor,
        details: { ...vendor.details, iban: { how: "TYPED", value } },
      });
    expect(with_("0".repeat(100))).toBe(true);
    expect(with_("0".repeat(101))).toBe(false);
    expect(with_(undefined)).toBe(false);
  });

  it("names its route", () => {
    expect(documentPayeePath("a")).toBe("/api/v1/documents/a/payee");
  });
});
