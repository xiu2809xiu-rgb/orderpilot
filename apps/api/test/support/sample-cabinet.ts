import type { ClassifiedDocumentType } from "@orderpilot/shared";
import { Database } from "../../src/database/database.js";
import { DocumentFilingService } from "../../src/modules/documents/document-filing.service.js";
import {
  putInCabinet,
  visitorOf,
  type CabinetDocument,
  type Visitor,
} from "./cabinet.js";
import { prismaOf } from "./documents.js";
import type { TestApp } from "./test-app.js";

// The papers that Spark's search is tried on: three of one PO from one customer,
// each with the PO number in another spelling, and what lies around them.
// Synthetic data only.

export const QUILLON = "Quillon Trading Pte Ltd";
export const HALVORN = "Halvorn Devices";

/** Newest first, as the cabinet lists them. */
export const SAMPLE_CABINET: readonly CabinetDocument[] = [
  {
    fileName: "scan_0031.pdf",
    type: "CUSTOMER_PO",
    fields: {
      poNumber: "PO-4500123",
      customerName: QUILLON,
      customerNumber: "C-0036",
      poDate: "2 Dec 2026",
      total: "12,500.00",
      currency: "USD",
    },
    parts: ["HX-MK-750B", "HX-MS-310"],
    confirmed: true,
    status: "CONFIRMED",
    orderNo: "SO-20261202-0001",
  },
  {
    fileName: "proforma.pdf",
    type: "PROFORMA_INVOICE",
    fields: {
      piNumber: "PI-7731",
      poNumber: "BC/2026/77",
      customerName: "Spectra Innovations",
      piDate: "5 Dec 2026",
    },
    parts: ["HX-MK-750B"],
  },
  {
    fileName: "december.pdf",
    type: "SALES_INVOICE",
    fields: {
      invoiceNumber: "88020",
      poNumber: "4500123",
      customerName: QUILLON,
      invoiceDate: "12 Dec 2026",
    },
    parts: ["CB-USB4-1M"],
  },
  {
    fileName: "scan-0032.pdf",
    type: "PACKING_LIST",
    fields: {
      packingListNumber: "PK-5512",
      poNumber: "PO 4500123",
      customerName: QUILLON,
      packingListDate: "14 Dec 2026",
    },
    parts: ["HX-MK-750B"],
  },
  {
    fileName: "barrow.pdf",
    type: "PACKING_LIST",
    fields: {
      packingListNumber: "PK-9001",
      poNumber: "PO-7700412",
      customerName: "Barrow Components",
      packingListDate: "3 Nov 2026",
    },
    parts: ["CB-USB4-1M"],
  },
  { fileName: "618-55512345.pdf", type: "AWB" },
  { fileName: "just came in.pdf", status: "READING" },
  // Read as an invoice, and nobody has said so yet: it files no number and no company.
  { fileName: "what is it.pdf", type: "SALES_INVOICE" },
];

/** A new visitor with these documents, the first one the newest, all of them stated to be synthetic. */
export async function visitorWith(
  t: TestApp,
  documents: readonly CabinetDocument[],
): Promise<Visitor & { readonly ids: readonly string[] }> {
  const visitor = await visitorOf(t, "SUPPORT");
  const ids: string[] = [];
  for (const [at, document] of documents.entries()) {
    ids.push(
      await putInCabinet(t, visitor, {
        attested: true,
        minutesAgo: at + 1,
        ...document,
      }),
    );
  }
  return { ...visitor, ids };
}

async function fileAgain(t: TestApp, documentId: string): Promise<void> {
  const filings = t.app.get(DocumentFilingService);
  await t.app.get(Database).transaction(() => filings.refresh(documentId));
}

const decidedBy = (id: string) => ({ decidedById: id, decidedAt: new Date() });

/** A person said on the review page what kind of paper this is. */
export async function decideType(
  t: TestApp,
  type: ClassifiedDocumentType,
  documentId: string,
  by: string,
): Promise<void> {
  await prismaOf(t).documentClassification.create({
    data: {
      documentId,
      runNo: 1,
      mock: true,
      model: "mock",
      promptVersion: "fixture/1",
      type,
      certainty: "clear",
      confidence: 0.95,
      reasons: [],
      evidence: "exact",
      segmentIds: [],
      decidedType: type,
      ...decidedBy(by),
    },
  });
  await fileAgain(t, documentId);
}

/** A person said that this PI asks to be paid to a vendor: the vendor's name is filed for it (ADR 0113). */
export async function paidTo(
  t: TestApp,
  vendorName: string,
  documentId: string,
  by: string,
): Promise<void> {
  await decideType(t, "PROFORMA_INVOICE", documentId, by);
  const none = "NONE";
  await prismaOf(t).documentPayee.create({
    data: {
      documentId,
      issuer: "VENDOR",
      vendorNo: "V-0001",
      vendorName,
      ways: { bankAccountNo: none, swiftCode: none, iban: none },
      sealed: { bankAccountNo: null, swiftCode: null, iban: null },
      ...decidedBy(by),
    },
  });
  await fileAgain(t, documentId);
}
