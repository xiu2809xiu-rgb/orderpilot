import { AsyncLocalStorage } from "node:async_hooks";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Database } from "../../src/database/database.js";
import type { ChangeInfo } from "../../src/modules/governance/approval-setup.service.js";
import { seedVendorBankBaselines } from "../../src/modules/governance/bank-baseline-seed.js";
import { BankDetailHoldService } from "../../src/modules/governance/bank-detail-hold.service.js";
import { BankHoldRepository } from "../../src/modules/governance/bank-hold.repository.js";
import {
  MASTER_DATA_READER,
  type MasterDataReader,
} from "../../src/modules/master-data/domain/master-data-reader.js";
import { auditEvents } from "../support/auth.js";
import { prismaOf } from "../support/documents.js";
import { resetTestData } from "../support/reset.js";
import { createTestApp, type TestApp } from "../support/test-app.js";

// What area 1 asks area 4's bank-detail control before a document is confirmed
// (#633, ADR 0113): store a vendor's details when it is first met, seal the
// ones a person gave, and compare them without holding anything. Obviously
// fake numbers: ZZ is not a country.

const BY: ChangeInfo = {
  actor: { kind: "system", name: "the test" },
  ip: null,
  traceId: "trace-first-sight",
};
const RECORD = {
  bankAccountNo: "000000009901",
  swiftCode: "DEMOZZ00",
  iban: "ZZ00DEMO0000000009901",
};
const OTHER = {
  bankAccountNo: "000000007702",
  swiftCode: "DEMOZZ77",
  iban: "ZZ00DEMO0000000007702",
};
const account = (accountCode: string, details = RECORD) => ({
  accountCode,
  details,
});

describe("the bank-detail control before a document is confirmed (#633)", () => {
  let t: TestApp;
  let vendors = 0;
  const nextVendor = () => `V-FIRST-${String(++vendors).padStart(2, "0")}`;
  const control = () => t.app.get(BankDetailHoldService);
  const storedCodes = async (vendorNo: string) =>
    (
      await prismaOf(t).vendorBankBaseline.findMany({
        where: { vendorNo },
        orderBy: { accountCode: "asc" },
      })
    ).map((row) => row.accountCode);

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp({
      BANK_FINGERPRINT_KEY: "made-up-fingerprint-key-for-this-test-0002",
    });
  }, 60_000);
  afterAll(async () => {
    await t.close();
  });

  it("stores every account of a vendor at its first sight, and none that turns up later", async () => {
    const vendorNo = nextVendor();
    expect(await control().knowsVendor(vendorNo)).toBe(false);
    const first = [account("EUR"), account("MAIN", OTHER)];
    expect(await control().recordFirstSight(vendorNo, first, BY)).toBe(2);
    expect(await control().knowsVendor(vendorNo)).toBe(true);
    const later = [...first, account("NEW", OTHER)];
    expect(await control().recordFirstSight(vendorNo, later, BY)).toBe(0);
    expect(await storedCodes(vendorNo)).toEqual(["EUR", "MAIN"]);
  });

  it("keeps to the first sight when the seed runs again", async () => {
    const reader = t.app.get<MasterDataReader>(MASTER_DATA_READER);
    const [vendor] = await reader.vendors();
    if (vendor === undefined) throw new Error("no synthetic vendor");
    const [first] = await reader.vendorBankAccounts(vendor.no);
    if (first === undefined) throw new Error("no synthetic bank account");
    const known = vi.spyOn(reader, "vendors").mockResolvedValue([vendor]);
    expect(await seedVendorBankBaselines(t.app)).toBe(
      "1 vendor bank accounts stored, 0 of known vendors left alone",
    );

    // Somebody adds an account to the vendor's record, and the seed runs again.
    const accounts = vi
      .spyOn(reader, "vendorBankAccounts")
      .mockResolvedValue([first, { ...first, ...OTHER, code: "NEW" }]);
    try {
      expect(await seedVendorBankBaselines(t.app)).toBe(
        "0 vendor bank accounts stored, 2 of known vendors left alone",
      );
    } finally {
      known.mockRestore();
      accounts.mockRestore();
    }
    expect(await storedCodes(vendor.no)).toEqual([first.code]);
    expect(
      await control().compare(vendor.no, control().seal(OTHER)),
    ).toMatchObject({ outcome: "differs" });
  });

  it("stores one of two sights that race, whole", async () => {
    const vendorNo = nextVendor();
    const stored = await Promise.all([
      control().recordFirstSight(vendorNo, [account("A"), account("B")], BY),
      control().recordFirstSight(vendorNo, [account("C"), account("D")], BY),
    ]);
    expect(stored.toSorted()).toEqual([0, 2]);
    expect([
      ["A", "B"],
      ["C", "D"],
    ]).toContainEqual(await storedCodes(vendorNo));
  });

  it("waits its turn behind anything else that decides about the same vendor", async () => {
    const vendorNo = nextVendor();
    const waiting = async () => {
      const [row] = await prismaOf(t).$queryRaw<{ n: number }[]>`
        SELECT count(*)::int AS n FROM pg_locks
        WHERE locktype = 'advisory' AND NOT granted
          AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`;
      return row?.n;
    };
    // Another request comes from outside the transaction that holds the vendor.
    const fromOutside = AsyncLocalStorage.snapshot();
    const other = await t.app.get(Database).transaction(async () => {
      await t.app.get(BankHoldRepository).lockVendor(vendorNo);
      const sight = fromOutside(() =>
        control().recordFirstSight(vendorNo, [account("MAIN")], BY),
      );
      await vi.waitFor(
        async () => {
          expect(await waiting()).toBe(1);
        },
        { timeout: 4_000, interval: 25 },
      );
      expect(await storedCodes(vendorNo)).toEqual([]);
      return { sight };
    });
    expect(await other.sight).toBe(1);
    expect(await storedCodes(vendorNo)).toEqual(["MAIN"]);
  });

  it("compares sealed details with the stored ones, and holds nothing by it", async () => {
    const vendorNo = nextVendor();
    await control().recordFirstSight(vendorNo, [account("MAIN")], BY);
    const compared = (details: Partial<typeof RECORD>) =>
      control().compare(vendorNo, control().seal(details));
    const rows = (await auditEvents(t)).length;
    expect(await compared(RECORD)).toEqual({
      outcome: "match",
      differingFields: [],
    });
    expect(await compared({ ...RECORD, iban: OTHER.iban })).toEqual({
      outcome: "differs",
      differingFields: ["iban"],
    });
    expect(await compared({})).toEqual({
      outcome: "no-details",
      differingFields: [],
    });
    expect((await auditEvents(t)).length).toBe(rows);
    expect(await control().openHoldCount(vendorNo)).toBe(0);
  });

  it("finds every detail of a vendor without stored ones different", async () => {
    const sealed = control().seal({ bankAccountNo: RECORD.bankAccountNo });
    expect(await control().compare(nextVendor(), sealed)).toEqual({
      outcome: "differs",
      differingFields: ["bankAccountNo"],
    });
  });

  it("opens the same hold for sealed details as for the numbers themselves", async () => {
    const vendorNo = nextVendor();
    await control().recordFirstSight(vendorNo, [account("MAIN")], BY);
    const report = {
      vendorNo,
      source: "vendor-pi",
      sourceRef: "PI-1",
    } as const;
    const sealed = await control().reportSealed(
      { ...report, details: control().seal(OTHER), changedByUserId: null },
      BY,
    );
    const plain = await control().reportDetails(
      { ...report, details: OTHER, changedByUserId: null },
      BY,
    );
    expect(sealed).toMatchObject({ outcome: "held" });
    expect(plain).toEqual(sealed);
    expect(await control().openHoldCount(vendorNo)).toBe(1);
  });

  it("gives back no number when it seals one", () => {
    const text = JSON.stringify(control().seal(OTHER));
    expect(text).toContain("7702");
    for (const number of Object.values(OTHER)) {
      expect(text).not.toContain(number);
    }
  });
});
