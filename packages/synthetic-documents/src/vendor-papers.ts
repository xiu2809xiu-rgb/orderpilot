import {
  BANK_DETAIL_KEYS,
  CONFIDENCE_HIGH,
  type BankDetailKey,
} from "@orderpilot/shared";
import {
  AS_OF,
  addDays,
  createSyntheticDataset,
  syntheticDataset,
  type SyntheticDataset,
  type VendorBankAccount,
} from "@orderpilot/synthetic-data";
import { PAGE } from "./canvas.js";
import { DEMO_REFERENCE_DATE, type GroundTruth } from "./demo.js";
import { TERMS } from "./facts-data.js";
import { factLine } from "./facts-lines.js";
import { dueNow, totalsOf, type DocumentFacts } from "./facts.js";
import { DEMO_LABEL } from "./model.js";
import { SELLER, type BankDetails } from "./parties.js";
import { find } from "./pinned.js";
import { drawDocument } from "./render.js";

/** A proforma invoice that a vendor sends for one of Spectra's purchase orders. */
export interface VendorPaper {
  /** The file name without its extension. */
  stem: string;
  purchaseOrderNo: string;
  /** Where it asks to be paid: into the account on the vendor's record, or into another. */
  account: "on-record" | "other";
  purpose: string;
}

/**
 * One paper of one vendor, printed twice, and only the account differs: that
 * is how a changed account arrives. `pickVendorPapers` picks the purchase
 * order, and a test keeps its answer equal to this list.
 */
export const VENDOR_PAPERS: readonly VendorPaper[] = [
  {
    stem: "vendor-pi-po-0061",
    purchaseOrderNo: "PO-0061",
    account: "on-record",
    purpose:
      "What a vendor sends for a purchase order of Spectra's. It asks to be paid into the account on the vendor's record, so confirming it holds nothing.",
  },
  {
    stem: "vendor-pi-po-0061-other-account",
    purchaseOrderNo: "PO-0061",
    account: "other",
    purpose:
      "The same paper with another account number and IBAN, for end-to-end test 4: confirming it holds the vendor's payments.",
  },
];

/**
 * The purchase order the papers are for: the first open one with two lines
 * whose vendor is paid in advance, so it waits for the vendor's proforma
 * invoice. One raised from an SPR is left out, because it belongs to a story
 * of its own.
 */
export function pickVendorPapers(dataset: SyntheticDataset): VendorPaper[] {
  const paidInAdvance = new Set(
    dataset.vendors
      .filter((vendor) => vendor.paymentTermsCode === "PREPAID")
      .map((vendor) => vendor.no),
  );
  const { no } = find(
    dataset.purchaseOrders,
    (order) =>
      order.status === "open" &&
      order.sprRecordNo === null &&
      order.lines.length === 2 &&
      paidInAdvance.has(order.buyFromVendorNo),
    "open purchase order of two lines to a vendor paid in advance",
  );
  return VENDOR_PAPERS.map((paper) => ({
    ...paper,
    stem: `vendor-pi-${no.toLowerCase()}${paper.account === "other" ? "-other-account" : ""}`,
    purchaseOrderNo: no,
  }));
}

/** As obviously fake as the accounts on the vendors' records, and none of them. */
const OTHER_ACCOUNT = {
  accountNo: "000000007702",
  iban: "ZZ00DEMO0000000007702",
} as const;

function bankOf(
  paper: VendorPaper,
  beneficiary: string,
  record: VendorBankAccount,
): BankDetails {
  return {
    beneficiary,
    bankName: record.name,
    swiftCode: record.swiftCode,
    ...(paper.account === "other"
      ? OTHER_ACCOUNT
      : { accountNo: record.bankAccountNo, iban: record.iban }),
  };
}

function sourcesOf(dataset: SyntheticDataset, purchaseOrderNo: string) {
  const order = find(
    dataset.purchaseOrders,
    (o) => o.no === purchaseOrderNo,
    `purchase order ${purchaseOrderNo}`,
  );
  const vendorNo = order.buyFromVendorNo;
  return {
    order,
    vendor: find(
      dataset.vendors,
      (v) => v.no === vendorNo,
      `vendor ${vendorNo}`,
    ),
    record: find(
      dataset.vendorBankAccounts,
      (account) => account.vendorNo === vendorNo,
      `bank account of ${vendorNo}`,
    ),
  };
}

const initials = (name: string): string =>
  name
    .split(" ")
    .map((word) => word.charAt(0))
    .join("");

/**
 * What the paper prints. The prices are those of the purchase order. The dates
 * come from the set on its fixed reference date, as on every demo file.
 */
function factsOf(paper: VendorPaper, dataset: SyntheticDataset): DocumentFacts {
  const { order, vendor, record } = sourcesOf(dataset, paper.purchaseOrderNo);
  const placed = sourcesOf(syntheticDataset({ referenceDate: AS_OF }), order.no)
    .order.orderDate;
  const issueDate = addDays(placed, 3);
  const lines = order.lines.map((line) =>
    factLine(
      find(dataset.items, (item) => item.no === line.no, `item ${line.no}`),
      { ...line, unitPrice: line.unitCost },
    ),
  );
  const totals = totalsOf(lines);
  return {
    kind: "PROFORMA_INVOICE",
    layout: "vendor",
    orderNo: order.no,
    partnerNo: vendor.no,
    number: `${initials(vendor.name)}-PI-${order.no.slice(3)}`,
    issueDate,
    otherDate: addDays(issueDate, 14),
    poNumber: order.no,
    seller: { name: vendor.name, address: ["1 Demo Road", "Demo City"] },
    // Spectra sells on every other paper of this package. On these it buys.
    buyer: SELLER,
    shipTo: SELLER,
    contact: "",
    incoterms: "CIF Singapore",
    paymentTerms: TERMS[vendor.paymentTermsCode] ?? vendor.paymentTermsCode,
    currency: "USD",
    lines,
    totals,
    due: dueNow(totals.amount, "100"),
    bank: bankOf(paper, vendor.name, record),
  };
}

export interface VendorPaperTruth extends Omit<
  GroundTruth,
  "orderNo" | "customerNo" | "mismatch"
> {
  purchaseOrderNo: string;
  vendorNo: string;
  /** The bank details on the page that are not the ones on the vendor's record. */
  notOnRecord: BankDetailKey[];
}

export async function renderVendorPaper(
  paper: VendorPaper,
  dataset: SyntheticDataset = createSyntheticDataset({
    referenceDate: DEMO_REFERENCE_DATE,
  }),
): Promise<{ pdf: Uint8Array; truth: VendorPaperTruth }> {
  const { record } = sourcesOf(dataset, paper.purchaseOrderNo);
  const drawn = await drawDocument(factsOf(paper, dataset), {
    scanned: false,
    uncertain: new Set(),
  });
  const printed = (key: BankDetailKey) =>
    drawn.fields.find((field) => field.key === key)?.value;
  return {
    pdf: drawn.bytes,
    truth: {
      label: DEMO_LABEL,
      file: `${paper.stem}.pdf`,
      documentType: drawn.kind,
      documentNumber: drawn.facts.number,
      layout: drawn.layout,
      readable: "text",
      purchaseOrderNo: paper.purchaseOrderNo,
      vendorNo: drawn.facts.partnerNo,
      purpose: paper.purpose,
      pageCount: drawn.pageCount,
      page: { width: PAGE.width, height: PAGE.height },
      confidenceThreshold: CONFIDENCE_HIGH,
      uncertainFieldCount: drawn.fields.filter((f) => f.uncertain).length,
      notOnRecord: BANK_DETAIL_KEYS.filter(
        (key) => printed(key) !== record[key],
      ),
      fields: drawn.fields,
    },
  };
}
