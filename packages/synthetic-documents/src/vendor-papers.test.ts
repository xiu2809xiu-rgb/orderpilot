import {
  BANK_DETAIL_KEYS,
  CONFIDENCE_HIGH,
  type BankDetailKey,
} from "@orderpilot/shared";
import {
  AS_OF,
  addDays,
  createSyntheticDataset,
} from "@orderpilot/synthetic-data";
import { beforeAll, describe, expect, it } from "vitest";
import { SELLER, SELLER_BANK } from "./parties.js";
import { generated, type Generated } from "./testing/generated.js";
import {
  VENDOR_PAPERS,
  pickVendorPapers,
  type VendorPaperTruth,
} from "./vendor-papers.js";

const dataset = createSyntheticDataset({ referenceDate: AS_OF });
let run: Generated;
beforeAll(async () => {
  run = await generated();
});

const paperWith = (account: "on-record" | "other"): VendorPaperTruth => {
  const stem = VENDOR_PAPERS.find((p) => p.account === account)?.stem ?? "";
  const truth = run.papers.get(stem);
  if (!truth) throw new Error(`No paper with the ${account} account`);
  return truth;
};
const value = (truth: VendorPaperTruth, id: string): string =>
  truth.fields.find((field) => field.id === id)?.value ?? "";
const detailsOf = (truth: VendorPaperTruth): Record<BankDetailKey, string> => ({
  bankAccountNo: value(truth, "bankAccountNo"),
  swiftCode: value(truth, "swiftCode"),
  iban: value(truth, "iban"),
});

/** What the data says of the purchase order and of the vendor it went to. */
function recordOf(truth: VendorPaperTruth) {
  const order = dataset.purchaseOrders.find(
    (o) => o.no === truth.purchaseOrderNo,
  );
  const vendor = dataset.vendors.find((v) => v.no === truth.vendorNo);
  const account = dataset.vendorBankAccounts.find(
    (a) => a.vendorNo === truth.vendorNo,
  );
  if (!order || !vendor || !account) throw new Error("Not in the data");
  return { order, vendor, account };
}

describe("the papers a vendor sends", () => {
  it.each([AS_OF, "2026-10-20", "2026-12-15", "2027-03-01"])(
    "are what the data of %s picks, so a change to the data fails here",
    (day) => {
      const set = createSyntheticDataset({ referenceDate: day });
      expect(pickVendorPapers(set)).toEqual(VENDOR_PAPERS);
    },
  );

  describe("among purchase orders that stand before theirs in the data", () => {
    const theirs = dataset.purchaseOrders.find((o) => o.no === "PO-0061");
    if (!theirs) throw new Error("No PO-0061 in the data");
    const onCredit =
      dataset.vendors.find((v) => v.paymentTermsCode !== "PREPAID")?.no ?? "";
    /** What is picked when a copy of their purchase order, changed like this, comes first. */
    const pickedAfter = (change: Partial<typeof theirs>) =>
      pickVendorPapers({
        ...dataset,
        purchaseOrders: [{ ...theirs, no: "PO-0009", ...change }, theirs],
      }).map((paper) => [paper.stem, paper.purchaseOrderNo]);

    it.each<[string, Partial<typeof theirs>]>([
      ["is no longer open", { status: "received" }],
      ["was raised from an SPR", { sprRecordNo: "SPR-0001" }],
      ["has one line", { lines: theirs.lines.slice(0, 1) }],
      ["went to a vendor on credit", { buyFromVendorNo: onCredit }],
    ])("pass over one that %s", (_what, change) => {
      expect(pickedAfter(change)).toEqual([
        ["vendor-pi-po-0061", "PO-0061"],
        ["vendor-pi-po-0061-other-account", "PO-0061"],
      ]);
    });

    it("take the first that fits, and are called after it", () => {
      expect(pickedAfter({})).toEqual([
        ["vendor-pi-po-0009", "PO-0009"],
        ["vendor-pi-po-0009-other-account", "PO-0009"],
      ]);
    });
  });

  it("are for a purchase order that waits to be paid in advance", () => {
    const { order, vendor } = recordOf(paperWith("on-record"));
    expect(order.buyFromVendorNo).toBe(vendor.no);
    expect(order.status).toBe("open");
    expect(vendor.paymentTermsCode).toBe("PREPAID");
  });

  it("bill Spectra for what the purchase order asked for, at its prices", () => {
    for (const truth of run.papers.values()) {
      const { order } = recordOf(truth);
      expect(value(truth, "customerName")).toBe(SELLER.name);
      expect(value(truth, "poNumber")).toBe(order.no);
      expect(value(truth, "total")).toBe(order.total);
      expect(value(truth, "amountDue")).toBe(order.total);
      expect(Number(value(truth, "balanceDue"))).toBe(0);
      order.lines.forEach((line, i) => {
        const at = (key: string) => value(truth, `lines.${key}[${String(i)}]`);
        const item = dataset.items.find((it) => it.no === line.no);
        expect(at("partNumber")).toBe(item?.partNumber);
        expect(at("description")).toBe(line.description);
        expect(at("quantity")).toBe(line.quantity);
        expect(at("unitPrice")).toBe(line.unitCost);
        expect(at("amount")).toBe(line.lineAmount);
      });
      expect(value(truth, "lines.partNumber[2]")).toBe("");
    }
  });

  it("are dated after the purchase order, on the reference date of all demo files", () => {
    for (const truth of run.papers.values()) {
      const { order } = recordOf(truth);
      const issued = value(truth, "piDate");
      expect(issued).toBe(addDays(order.orderDate, 3));
      expect(issued <= AS_OF).toBe(true);
      expect(value(truth, "validUntil")).toBe(addDays(issued, 14));
    }
  });

  it("ask for the money in the vendor's own name", () => {
    for (const truth of run.papers.values()) {
      const { vendor, account } = recordOf(truth);
      expect(value(truth, "bankBeneficiary")).toBe(vendor.name);
      expect(value(truth, "bankName")).toBe(account.name);
    }
  });

  it("differ in the account number and the IBAN alone", () => {
    const [known, other] = [paperWith("on-record"), paperWith("other")];
    expect(other.fields.map((f) => f.id)).toEqual(
      known.fields.map((f) => f.id),
    );
    const differing = known.fields
      .filter((field) => field.value !== value(other, field.id))
      .map((field) => field.id);
    expect(differing).toEqual(["bankAccountNo", "iban"]);
    expect(other.documentNumber).toBe(known.documentNumber);
  });

  it("say which details are not on the vendor's record", () => {
    const [known, other] = [paperWith("on-record"), paperWith("other")];
    const { account } = recordOf(known);
    for (const key of BANK_DETAIL_KEYS) {
      expect(detailsOf(known)[key], key).toBe(account[key]);
      expect(detailsOf(other)[key] !== account[key], key).toBe(
        other.notOnRecord.includes(key),
      );
    }
    expect(known.notOnRecord).toEqual([]);
    expect(other.notOnRecord).toEqual(["bankAccountNo", "iban"]);
  });

  it("have details that are obviously fake, and the other account is nobody's", () => {
    for (const truth of run.papers.values()) {
      const details = detailsOf(truth);
      expect(details.bankAccountNo).toMatch(/^0{8}\d{4}$/);
      expect(details.swiftCode).toMatch(/ZZ00$/);
      expect(details.iban).toMatch(/^ZZ00DEMO0{9}\d{4}$/);
      expect(value(truth, "bankName")).toContain("not a real bank");
    }
    const { bankAccountNo, iban } = detailsOf(paperWith("other"));
    for (const account of dataset.vendorBankAccounts) {
      expect(account.bankAccountNo).not.toBe(bankAccountNo);
      expect(account.iban).not.toBe(iban);
    }
    expect(SELLER_BANK.accountNo.replaceAll(" ", "")).not.toBe(bankAccountNo);
  });

  it("leave nothing uncertain for the Mock AI's recorded confidence", () => {
    for (const truth of run.papers.values()) {
      expect(truth.confidenceThreshold).toBe(CONFIDENCE_HIGH);
      expect(truth.uncertainFieldCount).toBe(0);
      expect(truth.fields.filter((f) => f.uncertain)).toEqual([]);
    }
  });
});
