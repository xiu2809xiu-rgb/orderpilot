import { describe, expect, it, vi } from "vitest";
import type { ChangeInfo } from "../governance/approval-setup.service.js";
import type { BankDetailHoldService } from "../governance/bank-detail-hold.service.js";
import type { MasterDataReader } from "./domain/master-data-reader.js";
import { VendorLookup } from "./vendor-lookup.js";

// A vendor for a document that asks one to be paid (#633, ADR 0113). Every
// name and account here is made up.

const BY: ChangeInfo = {
  actor: { kind: "system", name: "the test" },
  ip: null,
  traceId: "trace-v",
};
const ACCOUNT = {
  vendorNo: "V-0001",
  code: "MAIN",
  name: "Main account",
  bankAccountNo: "000000000001",
  swiftCode: "DEMOZZ00",
  iban: "ZZ00DEMO00000000000001",
  currencyCode: "USD",
};

function setup(known: boolean) {
  const reader = {
    vendors: vi.fn(() =>
      Promise.resolve([
        { no: "V-0001", name: "Demo Vendor Pte Ltd", balance: "12.00" },
        { no: "V-0002", name: "V-0009", balance: "0.00" },
      ]),
    ),
    vendorBankAccounts: vi.fn(() => Promise.resolve([ACCOUNT])),
  };
  const holds = {
    knowsVendor: vi.fn(() => Promise.resolve(known)),
    recordFirstSight: vi.fn(() => Promise.resolve(1)),
  };
  const lookup = new VendorLookup(
    reader as unknown as MasterDataReader,
    holds as unknown as BankDetailHoldService,
  );
  return { lookup, reader, holds };
}

describe("VendorLookup", () => {
  it("finds a vendor by its number, and hands out its number and name only", async () => {
    const { lookup } = setup(false);
    expect(await lookup.find("V-0001")).toEqual({
      no: "V-0001",
      name: "Demo Vendor Pte Ltd",
    });
  });

  it("finds nobody by a name, not even one that reads like a number", async () => {
    const { lookup } = setup(false);
    expect(await lookup.find("Demo Vendor Pte Ltd")).toBeNull();
    expect(await lookup.find("V-0009")).toBeNull();
    expect(await lookup.find("v-0001")).toBeNull();
  });

  it("hands every account of a vendor nobody has met to area 4, and to nobody else", async () => {
    const { lookup, holds, reader } = setup(false);
    await lookup.rememberBankDetails("V-0001", BY);
    expect(reader.vendorBankAccounts).toHaveBeenCalledWith("V-0001");
    expect(holds.recordFirstSight).toHaveBeenCalledWith(
      "V-0001",
      [{ accountCode: "MAIN", details: ACCOUNT }],
      BY,
    );
  });

  it("does not read the record of a vendor it knows, so a new account there is not taken for a first sight", async () => {
    const { lookup, holds, reader } = setup(true);
    await lookup.rememberBankDetails("V-0001", BY);
    expect(reader.vendorBankAccounts).not.toHaveBeenCalled();
    expect(holds.recordFirstSight).not.toHaveBeenCalled();
  });
});
