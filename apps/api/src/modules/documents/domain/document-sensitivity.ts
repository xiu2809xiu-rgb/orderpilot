import type { Classification, ReadableDocumentType } from "@orderpilot/shared";

/**
 * How sensitive the page of each type is on its way to a model (#633, ADR
 * 0113). A proforma invoice and an invoice can print the account to pay into,
 * and no filter takes it off the page, so the page counts as what is on it. A
 * type added to the list does not compile until somebody decides its word.
 */
const SENT_AS: Readonly<Record<ReadableDocumentType, Classification>> = {
  CUSTOMER_PO: "confidential",
  PACKING_LIST: "confidential",
  PROFORMA_INVOICE: "restricted",
  SALES_INVOICE: "restricted",
};

/** Null is a paper nobody knows the type of yet. It can be any of them, so it goes as the most sensitive one. */
export function sensitivityOf(
  type: ReadableDocumentType | null,
): Classification {
  return type === null ? "restricted" : SENT_AS[type];
}
