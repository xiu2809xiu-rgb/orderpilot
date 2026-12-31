import type { DocumentListRow } from "@orderpilot/shared";
import { beforeAll, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { documentColumns } from "./documentColumns";
import {
  confirmedPo,
  documentRow,
  MASKED,
  PAGE_WORDS,
  readInvoice,
} from "./documentsTestKit";

beforeAll(async () => {
  await i18n.loadNamespaces(PAGE_WORDS);
});

/** What an export writes for a row, by the heading of each column. */
function written(row: DocumentListRow) {
  const t = i18n.getFixedT("en", "documents");
  const columns = documentColumns(t, {
    reviewHref: undefined,
    opensOrders: true,
    search: "",
  });
  return Object.fromEntries(
    columns.map(({ header, exportValue }) => [header, exportValue?.(row)]),
  );
}

describe("an export of the documents", () => {
  it("writes what a row says in words, and its days so that a sheet can sort them", () => {
    const row = confirmedPo(1, { createdAt: "2026-12-30T16:30:00.000Z" });
    expect(written(row)).toEqual({
      Document: "PO-4500123, Customer PO",
      Company: "C-0036 Quillon Trading",
      State: "Confirmed",
      "Document date": "2026-12-17",
      Amount: "USD 7,862.10",
      Order: "SO-20261202-0001",
      // Half past midnight in Singapore.
      Uploaded: "2026-12-31",
      "PO number": "PO-4500123",
      File: "synthetic order 0001.pdf",
      Kind: "PDF",
      Size: "84 KB",
      "Stored by": "Support",
    });
  });

  it("says that the AI alone read a row, and that an amount is hidden", () => {
    expect(written(readInvoice(1, { amount: MASKED }))).toMatchObject({
      Document: "PI-7731, Proforma invoice for PO 4500124",
      Company: "Barrow Components",
      State: "Needs review, read by AI",
      Amount: "Hidden",
    });
  });

  it("leaves empty what nobody knows", () => {
    const row = documentRow(1, "failed", { kind: null, storedBy: null });
    expect(written(row)).toMatchObject({
      Document: "synthetic order 0001.pdf",
      Company: "",
      State: "Failed",
      "Document date": null,
      Amount: null,
      Order: null,
      "PO number": null,
      Kind: "Unknown",
      "Stored by": null,
    });
  });
});
