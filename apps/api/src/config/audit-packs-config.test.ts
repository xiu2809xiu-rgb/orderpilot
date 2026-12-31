import { describe, expect, it } from "vitest";
import { baseEnv } from "../../test/support/base-env.js";
import { AppConfig } from "./app-config.js";

const papersOf = (AUDIT_PACK_PAPERS?: string) =>
  AppConfig.fromEnv(baseEnv({ AUDIT_PACK_PAPERS })).auditPacks.papers;

/** What A-57 assumes: the approvals stand in each order's history, so they are no paper. */
const ASSUMED = [
  ["CUSTOMER_PO"],
  ["PROFORMA_INVOICE"],
  ["SALES_INVOICE"],
  ["PACKING_LIST"],
  ["AWB", "BILL_OF_LADING"],
  ["PAYMENT_ADVICE"],
];

describe("what an auditor asks for with an invoice", () => {
  it("is the assumed list while the setting is absent or blank", () => {
    expect(papersOf()).toEqual(ASSUMED);
    expect(papersOf("")).toEqual(ASSUMED);
  });

  it("is read from the setting, where a slash means that one of them is enough", () => {
    expect(papersOf("SALES_INVOICE, AWB / BILL_OF_LADING")).toEqual([
      ["SALES_INVOICE"],
      ["AWB", "BILL_OF_LADING"],
    ]);
  });

  it("stops the start when it names a kind that does not exist, or none", () => {
    for (const list of ["SALES_INVOICE,CERTIFICATE", "SALES_INVOICE,", "|"]) {
      expect(() => papersOf(list)).toThrow("AUDIT_PACK_PAPERS");
    }
  });
});
