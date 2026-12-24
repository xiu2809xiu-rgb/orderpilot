import {
  addDays,
  type PurchaseOrder,
  type Vendor,
} from "@orderpilot/synthetic-data";
import { idFor } from "./ids.js";
import type { Row } from "./odata.js";
import { firstEtag, stampOf, termDays, withPrefix } from "./records-master.js";

export interface PurchaseRecords {
  purchaseOrders: Row[];
  purchaseOrderLines: Row[];
  purchaseReceipts: Row[];
  purchaseReceiptLines: Row[];
  purchaseInvoices: Row[];
  purchaseInvoiceLines: Row[];
}

type PurchaseLine = PurchaseOrder["lines"][number];

export const roundMoney = (value: number): number =>
  Math.round(value * 100) / 100;

/** The vendor fields every purchase document carries. */
export function vendorFields(
  vendorNo: string,
  name: string,
): Record<string, string> {
  return {
    vendorId: idFor("vendor", vendorNo),
    vendorNumber: vendorNo,
    vendorName: name,
    payToVendorId: idFor("vendor", vendorNo),
    payToVendorNumber: vendorNo,
    payToName: name,
  };
}

export function totalsOf(
  lineAmounts: readonly number[],
): Record<string, number> {
  const total = roundMoney(lineAmounts.reduce((a, b) => a + b, 0));
  return {
    discountAmount: 0,
    totalAmountExcludingTax: total,
    totalTaxAmount: 0,
    totalAmountIncludingTax: total,
  };
}

/** A line of a purchase document: `received` is what has come in, `invoiced` what is billed. */
export function purchaseLine(
  kind: string,
  document: Row,
  line: Pick<PurchaseLine, "no" | "description" | "quantity" | "unitCost">,
  at: number,
  progress: { received: number; invoiced: number },
): Row {
  const quantity = Number(line.quantity);
  const unitCost = Number(line.unitCost);
  const net = roundMoney(quantity * unitCost);
  return {
    id: idFor(`${kind}Line`, `${String(document.number)}/${String(at)}`),
    documentId: document.id,
    sequence: (at + 1) * 10000,
    itemId: idFor("item", line.no),
    lineType: "Item",
    lineObjectNumber: line.no,
    description: line.description,
    unitOfMeasureCode: "PCS",
    directUnitCost: unitCost,
    quantity,
    receivedQuantity: progress.received,
    invoicedQuantity: progress.invoiced,
    discountAmount: 0,
    discountPercent: 0,
    netAmount: net,
    netTaxAmount: 0,
    netAmountIncludingTax: net,
    expectedReceiptDate: "",
  };
}

export function purchaseOrderHeader(
  po: Pick<
    PurchaseOrder,
    "no" | "orderDate" | "expectedReceiptDate" | "currencyCode"
  >,
  vendor: { no: string; name: string },
  lineAmounts: readonly number[],
  asOf: string,
): Row {
  return {
    "@odata.etag": firstEtag(),
    id: idFor("purchaseOrder", po.no),
    number: po.no,
    orderDate: po.orderDate,
    postingDate: po.orderDate,
    ...vendorFields(vendor.no, vendor.name),
    currencyCode: po.currencyCode,
    pricesIncludeTax: false,
    fullyReceived: false,
    status: "Open",
    expectedReceiptDate: po.expectedReceiptDate,
    ...totalsOf(lineAmounts),
    lastModifiedDateTime: stampOf(asOf),
  };
}

/** The receipt and the invoice that posting a purchase order leaves behind. */
export function postedDocuments(
  po: {
    no: string;
    currencyCode: string;
    vendorNo: string;
    vendorName: string;
    paymentTermsCode: string;
    postingDate: string;
    lines: readonly Pick<
      PurchaseLine,
      "no" | "description" | "quantity" | "unitCost"
    >[];
  },
  asOf: string,
): { receipt: Row; receiptLines: Row[]; invoice: Row; invoiceLines: Row[] } {
  const amounts = po.lines.map((l) =>
    roundMoney(Number(l.quantity) * Number(l.unitCost)),
  );
  const receipt: Row = {
    id: idFor("purchaseReceipt", po.no),
    number: withPrefix(po.no, "PR"),
    invoiceNumber: withPrefix(po.no, "PI"),
    orderNumber: po.no,
    postingDate: po.postingDate,
    ...vendorFields(po.vendorNo, po.vendorName),
    currencyCode: po.currencyCode,
    ...totalsOf(amounts),
    lastModifiedDateTime: stampOf(asOf),
  };
  const due = addDays(po.postingDate, termDays(po.paymentTermsCode));
  const invoice: Row = {
    id: idFor("purchaseInvoice", po.no),
    number: withPrefix(po.no, "PI"),
    invoiceDate: po.postingDate,
    postingDate: po.postingDate,
    dueDate: due,
    vendorInvoiceNumber: `VINV-${po.vendorNo}-${po.no.slice(po.no.indexOf("-") + 1)}`,
    purchaseOrderNumber: po.no,
    ...vendorFields(po.vendorNo, po.vendorName),
    currencyCode: po.currencyCode,
    status: due <= addDays(asOf, -14) ? "Paid" : "Open",
    ...totalsOf(amounts),
    lastModifiedDateTime: stampOf(asOf),
  };
  const receiptLines: Row[] = [];
  const invoiceLines: Row[] = [];
  po.lines.forEach((l, at) => {
    const done = { received: Number(l.quantity), invoiced: Number(l.quantity) };
    receiptLines.push(purchaseLine("purchaseReceipt", receipt, l, at, done));
    invoiceLines.push(purchaseLine("purchaseInvoice", invoice, l, at, done));
  });
  return { receipt, receiptLines, invoice, invoiceLines };
}

/**
 * An open purchase order stays a purchase order. One whose goods arrived is
 * already received and invoiced, which in Business Central takes it off the
 * list of orders and leaves a receipt and an invoice, so that is what it
 * becomes here (`receiveAndInvoice` does the same to an open one).
 */
export function buildPurchase(
  purchaseOrders: readonly PurchaseOrder[],
  vendors: readonly Vendor[],
  asOf: string,
): PurchaseRecords {
  const out: PurchaseRecords = {
    purchaseOrders: [],
    purchaseOrderLines: [],
    purchaseReceipts: [],
    purchaseReceiptLines: [],
    purchaseInvoices: [],
    purchaseInvoiceLines: [],
  };
  const byNo = new Map(vendors.map((v) => [v.no, v]));
  for (const po of purchaseOrders) {
    const vendor = byNo.get(po.buyFromVendorNo);
    const name = vendor?.name ?? "";
    if (po.status === "open") {
      const amounts = po.lines.map((l) => Number(l.lineAmount));
      const doc = purchaseOrderHeader(
        po,
        { no: po.buyFromVendorNo, name },
        amounts,
        asOf,
      );
      out.purchaseOrders.push(doc);
      po.lines.forEach((l, at) => {
        const received = Number(l.quantity) - Number(l.outstandingQuantity);
        out.purchaseOrderLines.push({
          "@odata.etag": firstEtag(),
          ...purchaseLine("purchaseOrder", doc, l, at, {
            received,
            invoiced: 0,
          }),
          expectedReceiptDate: po.expectedReceiptDate,
        });
      });
      continue;
    }
    const posted = postedDocuments(
      {
        no: po.no,
        currencyCode: po.currencyCode,
        vendorNo: po.buyFromVendorNo,
        vendorName: name,
        paymentTermsCode: vendor?.paymentTermsCode ?? "",
        postingDate: po.expectedReceiptDate,
        lines: po.lines,
      },
      asOf,
    );
    out.purchaseReceipts.push(posted.receipt);
    out.purchaseReceiptLines.push(...posted.receiptLines);
    out.purchaseInvoices.push(posted.invoice);
    out.purchaseInvoiceLines.push(...posted.invoiceLines);
  }
  return out;
}
