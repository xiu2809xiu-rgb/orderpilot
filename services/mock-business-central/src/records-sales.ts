import {
  addDays,
  SAMPLE_SCREEN_STATES,
  type Customer,
  type SampleOrder,
} from "@orderpilot/synthetic-data";
import { idFor } from "./ids.js";
import type { Row } from "./odata.js";
import { stampOf, termDays, withPrefix } from "./records-master.js";

export interface SalesRecords {
  salesQuotes: Row[];
  salesQuoteLines: Row[];
  salesOrders: Row[];
  salesOrderLines: Row[];
  salesInvoices: Row[];
  salesInvoiceLines: Row[];
  salesCreditMemos: Row[];
  salesCreditMemoLines: Row[];
}

type OrderLine = SampleOrder["lines"][number];

const rank = (order: SampleOrder): number =>
  SAMPLE_SCREEN_STATES.indexOf(order.sampleScreenState);
const INVOICED = SAMPLE_SCREEN_STATES.indexOf("sample-invoiced");

/**
 * Business Central's own status, in API v2.0's three words: an order being
 * worked on is Draft, one in an approval or waiting for a prepayment is In
 * Review, and a released one is Open. The status as Business Central shows it
 * stays in `businessCentralStatus` (ours).
 */
const API_STATUS: Readonly<Record<string, string>> = {
  Open: "Draft",
  Released: "Open",
  "Pending Approval": "In Review",
  "Pending Prepayment": "In Review",
};

const sum = (
  lines: readonly OrderLine[],
  pick: (l: OrderLine) => number,
): number =>
  Math.round(lines.reduce((total, line) => total + pick(line), 0) * 100) / 100;

function addressFields(order: SampleOrder, customer: Customer | undefined) {
  const { shipTo } = order;
  return {
    sellToAddressLine1: customer?.addressLine1 ?? "",
    sellToAddressLine2: customer?.addressLine2 ?? "",
    sellToCity: customer?.city ?? "",
    sellToState: customer?.state ?? "",
    sellToCountry: customer?.countryRegionCode ?? "",
    sellToPostCode: customer?.postalCode ?? "",
    shipToName: shipTo.name,
    shipToAddressLine1: shipTo.addressLine1,
    shipToAddressLine2: shipTo.addressLine2,
    shipToCity: shipTo.city,
    shipToCountry: shipTo.countryRegionCode,
    shipToPostCode: shipTo.postalCode,
  };
}

interface HeaderInput {
  kind: string;
  number: string;
  order: SampleOrder;
  customer: Customer | undefined;
  asOf: string;
  lines: readonly OrderLine[];
}

/** The fields every sales document shares. */
function header(input: HeaderInput): Row {
  const { order, customer, lines } = input;
  const total = sum(lines, (l) => Number(l.lineAmount));
  const no = order.header.sellToCustomerNo;
  return {
    id: idFor(input.kind, input.number),
    number: input.number,
    externalDocumentNumber: order.header.externalDocumentNo,
    customerId: idFor("customer", no),
    customerNumber: no,
    customerName: customer?.name ?? "",
    billToName: customer?.name ?? "",
    billToCustomerId: idFor("customer", no),
    billToCustomerNumber: no,
    ...addressFields(order, customer),
    currencyCode: order.header.currencyCode,
    pricesIncludeTax: false,
    discountAmount: 0,
    totalAmountExcludingTax: total,
    totalTaxAmount: 0,
    totalAmountIncludingTax: total,
    lastModifiedDateTime: stampOf(input.asOf),
  };
}

function lineRow(
  kind: string,
  document: Row,
  line: OrderLine,
  at: number,
  shipped: boolean,
): Row {
  const quantity = Number(line.quantity);
  const done = shipped ? quantity : Number(line.quantityShipped);
  return {
    id: idFor(`${kind}Line`, `${String(document.number)}/${String(at)}`),
    documentId: document.id,
    sequence: (at + 1) * 10000,
    itemId: idFor("item", line.no),
    lineType: line.type === "Item" ? "Item" : "Comment",
    lineObjectNumber: line.no,
    description: line.description,
    unitOfMeasureCode: "PCS",
    unitPrice: Number(line.unitPrice),
    quantity,
    discountAmount: 0,
    discountPercent: 0,
    taxCode: "",
    netAmount: Number(line.lineAmount),
    netTaxAmount: 0,
    netAmountIncludingTax: Number(line.lineAmount),
    shippedQuantity: done,
    invoicedQuantity: shipped ? quantity : 0,
  };
}

export function buildSales(
  orders: readonly SampleOrder[],
  customers: readonly Customer[],
  asOf: string,
): SalesRecords {
  const out: SalesRecords = {
    salesQuotes: [],
    salesQuoteLines: [],
    salesOrders: [],
    salesOrderLines: [],
    salesInvoices: [],
    salesInvoiceLines: [],
    salesCreditMemos: [],
    salesCreditMemoLines: [],
  };
  const byNo = new Map(customers.map((c) => [c.no, c]));
  let invoiced = 0;
  orders.forEach((order, index) => {
    const customer = byNo.get(order.header.sellToCustomerNo);
    const lines = order.lines;

    // A quote came first for every third order, at the same prices.
    if (index % 3 === 0) {
      const date = addDays(order.header.orderDate, -5);
      const quote: Row = {
        ...header({
          kind: "salesQuote",
          number: withPrefix(order.header.no, "SQ"),
          order,
          customer,
          asOf,
          lines,
        }),
        documentDate: date,
        validUntilDate: addDays(date, 30),
        acceptedDate: order.header.orderDate,
        status: "Accepted",
      };
      out.salesQuotes.push(quote);
      lines.forEach((l, at) =>
        out.salesQuoteLines.push(lineRow("salesQuote", quote, l, at, false)),
      );
    }

    // An order the mock holds is one Business Central has (it has a status)
    // and has not yet invoiced: once invoiced it becomes an invoice.
    if (order.header.navisionStatus !== null && rank(order) < INVOICED) {
      const doc: Row = {
        ...header({
          kind: "salesOrder",
          number: order.header.no,
          order,
          customer,
          asOf,
          lines,
        }),
        orderDate: order.header.orderDate,
        postingDate: order.header.orderDate,
        requestedDeliveryDate: order.header.shipmentDate ?? "",
        partialShipping: true,
        fullyShipped: lines.every((l) => l.quantity === l.quantityShipped),
        status: API_STATUS[order.header.navisionStatus] ?? "Draft",
        // Ours: Business Central's own status words and the fields behind the gate.
        businessCentralStatus: order.header.navisionStatus,
        prepaymentPercent: Number(order.header.prepaymentPercent),
        shipmentMethodCode: order.header.shipmentMethodCode ?? "",
        shippingAgentCode: order.header.shippingAgentCode ?? "",
        packageTrackingNumber: order.header.packageTrackingNo ?? "",
      };
      out.salesOrders.push(doc);
      lines.forEach((l, at) =>
        out.salesOrderLines.push(lineRow("salesOrder", doc, l, at, false)),
      );
    }

    const invoiceDoc = order.documents.find((d) => d.type === "SALES_INVOICE");
    if (invoiceDoc?.number && invoiceDoc.receivedAt) {
      invoiced += 1;
      const date = invoiceDoc.receivedAt.slice(0, 10);
      const closed = order.sampleScreenState === "sample-closed";
      const invoice: Row = {
        ...header({
          kind: "salesInvoice",
          number: invoiceDoc.number,
          order,
          customer,
          asOf,
          lines,
        }),
        invoiceDate: date,
        postingDate: date,
        dueDate: addDays(date, termDays(customer?.paymentTermsCode ?? "")),
        customerPurchaseOrderReference: order.header.externalDocumentNo,
        orderNumber: order.header.no,
        status: closed ? "Paid" : "Open",
        remainingAmount: closed ? 0 : sum(lines, (l) => Number(l.lineAmount)),
      };
      out.salesInvoices.push(invoice);
      lines.forEach((l, at) =>
        out.salesInvoiceLines.push(
          lineRow("salesInvoice", invoice, l, at, true),
        ),
      );

      // One in five closed invoices was part-credited: one unit of its first line.
      const first = lines[0];
      if (closed && invoiced % 5 === 0 && first) {
        const credited = {
          ...first,
          quantity: "1",
          lineAmount: first.unitPrice,
        };
        const memoDate = [addDays(date, 7), asOf].sort()[0] ?? date;
        const memo: Row = {
          ...header({
            kind: "salesCreditMemo",
            number: withPrefix(invoiceDoc.number, "SCM"),
            order,
            customer,
            asOf,
            lines: [credited],
          }),
          creditMemoDate: memoDate,
          postingDate: memoDate,
          dueDate: memoDate,
          invoiceNumber: invoiceDoc.number,
          status: "Open",
          remainingAmount: Number(first.unitPrice),
        };
        out.salesCreditMemos.push(memo);
        out.salesCreditMemoLines.push(
          lineRow("salesCreditMemo", memo, credited, 0, true),
        );
      }
    }
  });
  return out;
}
