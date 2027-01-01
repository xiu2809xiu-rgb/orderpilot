import { randomUUID } from "node:crypto";
import { PDFDocument, StandardFonts } from "pdf-lib";

// A one-page customer PO, written when it is needed. Synthetic data only: the
// customer is one of the demo's own and its part number is made up.

export interface PurchaseOrder {
  readonly number: string;
  readonly customer: string;
  readonly item: string;
  readonly quantity: number;
  /** The day printed on it, as YYYY-MM-DD. */
  readonly date?: string;
  /** A line in the margin that is not part of the order. */
  readonly note?: string;
}

/** Two of them are never the same file, so the app does not take one for a copy of an earlier upload. */
export async function purchaseOrderPdf({
  number,
  customer,
  item,
  quantity,
  date,
  note,
}: PurchaseOrder): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Synthetic demo data ${randomUUID()}`);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595, 842]);
  const lines = [
    "PURCHASE ORDER",
    "Synthetic demo data",
    `PO number: ${number}`,
    ...(date === undefined ? [] : [`PO date: ${date}`]),
    `Customer: ${customer}`,
    "Currency: USD",
    `1   ${item}   ${String(quantity)} pcs`,
    ...(note === undefined ? [] : [note]),
  ];
  lines.forEach((line, index) => {
    page.drawText(line, { x: 50, y: 780 - index * 32, size: 12, font });
  });
  return doc.save();
}
