import { CLASSIFIED_DOCUMENT_TYPES, ROLES } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import {
  canSeeVendorAccount,
  mayShowVendorAccount,
} from "./vendor-account-rule.js";

const ORDER = "SO-20261203-0001";

/** The kinds of paper that count as a vendor's, on an order and hanging on none. */
function counted(orderNo: string | null) {
  return CLASSIFIED_DOCUMENT_TYPES.filter((settledType) =>
    mayShowVendorAccount({ issuer: null, settledType, orderNo }),
  );
}

describe("a page that can show a vendor's bank account", () => {
  it("is whatever a person said is a vendor's, and never what they said is ours", () => {
    for (const settledType of [null, ...CLASSIFIED_DOCUMENT_TYPES]) {
      for (const orderNo of [ORDER, null]) {
        const paper = { settledType, orderNo };
        expect(mayShowVendorAccount({ ...paper, issuer: "VENDOR" })).toBe(true);
        expect(mayShowVendorAccount({ ...paper, issuer: "OWN" })).toBe(false);
      }
    }
  });

  it("is any paper that nobody has settled yet, also on an order", () => {
    const paper = { issuer: null, settledType: null };
    expect(mayShowVendorAccount({ ...paper, orderNo: ORDER })).toBe(true);
    expect(mayShowVendorAccount({ ...paper, orderNo: null })).toBe(true);
  });

  it("is on an order a proforma invoice, and a paper of no better name", () => {
    expect(counted(ORDER)).toEqual(["PROFORMA_INVOICE", "OTHER"]);
  });

  it("is on no order each kind that can ask for a payment", () => {
    expect(counted(null)).toEqual([
      "PROFORMA_INVOICE",
      "SALES_INVOICE",
      "OTHER",
    ]);
  });
});

describe("who may see it", () => {
  it("is who sees the account in the vendor's record: Finance alone", () => {
    expect(ROLES.filter(canSeeVendorAccount)).toEqual(["FINANCE"]);
  });
});
