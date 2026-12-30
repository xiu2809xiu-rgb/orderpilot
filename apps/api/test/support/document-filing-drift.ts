import { expect } from "vitest";
import { DocumentFilingRepository } from "../../src/modules/documents/document-filing.repository.js";
import { DocumentRepository } from "../../src/modules/documents/document.repository.js";
import {
  DocumentFilingRecord,
  type FilingFacts,
} from "../../src/modules/documents/domain/document-filing-record.js";
import { prismaOf } from "./documents.js";
import type { TestApp } from "./test-app.js";

/**
 * The facts of a document read through the repositories and the tables, not
 * through the filing service's own loader: a loader that forgot a fact would
 * agree with itself, and this one must not.
 */
export async function factsFromScratch(
  t: TestApp,
  documentId: string,
): Promise<FilingFacts> {
  const documents = t.app.get(DocumentRepository);
  const document = await documents.findById(documentId);
  if (document === null) throw new Error("no such document");
  const extraction = await documents.extractionOf(documentId);
  const link = await prismaOf(t).salesOrderAttachment.findUnique({
    where: { documentId },
  });
  const payee = await prismaOf(t).documentPayee.findUnique({
    where: { documentId },
  });
  const isPi = document.classification?.decidedType === "PROFORMA_INVOICE";
  return {
    documentId,
    fileName: document.fileName,
    storedById: document.uploadedById,
    dedupeScope: document.dedupeScope,
    classifiedType: document.classification?.type ?? null,
    decidedType: document.classification?.decidedType ?? null,
    readAs: extraction?.readAs ?? null,
    fields: (extraction?.fields ?? []).map((field) => ({
      key: field.key,
      lineIndex: field.lineIndex,
      value: field.value,
      finalValue: field.finalValue,
      reviewStatus: field.reviewStatus,
    })),
    droppedLines: extraction?.droppedLines ?? [],
    madeOrderNo: document.orderNo,
    attachedOrderNo: link?.orderNo ?? null,
    vendorName: isPi ? (payee?.vendorName ?? null) : null,
  };
}

/** What the stored filing says, in the shape of a computed record. */
export async function storedFiling(t: TestApp, documentId: string) {
  const row = await t.app.get(DocumentFilingRepository).find(documentId);
  if (row === null) return null;
  return {
    docType: row.docType,
    typeDecided: row.typeDecided,
    customerNo: row.customerNo,
    companyName: row.companyName,
    poNo: row.poNo,
    poKey: row.poKey,
    documentNo: row.documentNo,
    documentNoKey: row.documentNoKey,
    documentDate: row.documentDate?.toISOString().slice(0, 10) ?? null,
    amount: row.amount?.toFixed(2) ?? null,
    currency: row.currency,
    valuesConfirmed: row.valuesConfirmed,
    storedById: row.storedById,
    dedupeScope: row.dedupeScope,
    orderNo: row.orderNo,
    orderLinkKind: row.orderLinkKind,
    searchText: row.searchText,
    parts: row.parts
      .map((part) => ({ partNo: part.partNo, partKey: part.partKey }))
      .sort((a, b) => a.partKey.localeCompare(b.partKey)),
  };
}

/** The filing a document should have, computed from scratch, in the same shape. */
export async function computedFiling(t: TestApp, documentId: string) {
  const record = DocumentFilingRecord.of(await factsFromScratch(t, documentId));
  return {
    docType: record.docType,
    typeDecided: record.typeDecided,
    customerNo: record.customerNo,
    companyName: record.companyName,
    poNo: record.poNo,
    poKey: record.poKey,
    documentNo: record.documentNo,
    documentNoKey: record.documentNoKey,
    documentDate: record.documentDate,
    amount: record.amount,
    currency: record.currency,
    valuesConfirmed: record.valuesConfirmed,
    storedById: record.storedById,
    dedupeScope: record.dedupeScope,
    orderNo: record.orderNo,
    orderLinkKind: record.orderLinkKind,
    searchText: record.searchText,
    parts: [...record.parts].sort((a, b) => a.partKey.localeCompare(b.partKey)),
  };
}

/** The stored filing equals the filing computed from scratch. Returns it, for the literal checks of the flow. */
export async function expectFilingFresh(t: TestApp, documentId: string) {
  const stored = await storedFiling(t, documentId);
  expect(stored, "the document has a filing").not.toBeNull();
  expect(stored).toEqual(await computedFiling(t, documentId));
  return stored;
}
