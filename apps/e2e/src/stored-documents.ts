import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, type Page } from "@playwright/test";
import { decideTheFields } from "./decide-fields.js";
import { chooseOrder } from "./long-waits.js";
import { madePdf, type PdfLine, type PdfSize } from "./made-pdf.js";

// Documents that are stored and read, so that a test can open the page they
// lead to. Each returns its address. One sign-in may send ten files an hour.

const READ_WITHIN_MS = 45_000;

const DEMO_DOCUMENTS = path.resolve(
  import.meta.dirname,
  "../../web/public/demo-documents",
);

const pressRead = (page: Page) =>
  page.getByRole("button", { name: "Read with Spark" }).click();

async function addressOnceRead(page: Page): Promise<string> {
  await expect(page.getByRole("group", { name: "Fields found" })).toBeVisible({
    timeout: READ_WITHIN_MS,
  });
  return page.url();
}

async function confirmType(page: Page): Promise<void> {
  await page
    .getByRole("region", { name: "Document type" })
    .getByRole("button", { name: "Confirm type" })
    .click({ timeout: READ_WITHIN_MS });
}

/** A customer's purchase order, as a PDF. It waits for a decision on its fields. */
export async function storeOrder(page: Page): Promise<string> {
  await chooseOrder(page);
  await pressRead(page);
  return addressOnceRead(page);
}

/** What to type for a field without a Confirm, by the words of its name. */
export function typedFor(label: string): string {
  if (label.includes("date")) return "2026-12-01";
  if (label.includes("currency")) return "USD";
  if (label.includes("quantity")) return "12";
  if (/price|amount|total|tax|freight/.test(label)) return "10.00";
  return "Checked by a person";
}

/** A customer's purchase order that a person has confirmed. The address is that of a new order from it. */
export async function storeOrderToStart(page: Page): Promise<string> {
  await storeOrder(page);
  await confirmType(page);
  await expect(page.getByText(/^Confirmed by you, /).first()).toBeVisible();
  await decideTheFields(page, typedFor);
  await page.getByRole("button", { name: "Confirm the document" }).click();
  const start = page.getByRole("link", { name: "Create order" });
  await expect(start).toBeVisible();
  const address = await start.getAttribute("href");
  if (!address) throw new Error("Create order leads nowhere.");
  return address;
}

/** A number of its own each time: a file sent twice would come back as already stored. */
const numberOf = (kind: "PL" | "PI" | "PO") =>
  `${kind}-${randomUUID().slice(0, 8)}`;

/** A file as a file field of a page takes it. */
export interface FileToSend {
  readonly name: string;
  readonly mimeType: string;
  readonly buffer: Buffer;
}

/** A PDF of the demo folder under another name. Its tail makes it a new file each time. */
export async function demoPaper(
  fileName: string,
  name: string,
): Promise<FileToSend> {
  const original = await readFile(path.join(DEMO_DOCUMENTS, fileName));
  const tail = Buffer.from(`\n% end to end ${randomUUID()}\n`);
  return {
    name,
    mimeType: "application/pdf",
    buffer: Buffer.concat([original, tail]),
  };
}

/** The columns of an order's item table, in points from the left edge. */
const COLUMNS = [56, 150, 340, 420, 500] as const;
const rowOf = (...cells: readonly string[]): PdfLine =>
  COLUMNS.map((x, at) => ({ x, words: cells[at] ?? "" }));

/**
 * A customer's purchase order of as many pages as asked: the order on the
 * first, and the buyer's terms on the others. They are A4 sheets, or have the
 * sizes given. The AI reads the fields of six pages at most; the server keeps up
 * to twenty.
 */
export function longOrder(
  pages: number,
  sizes?: readonly PdfSize[],
): FileToSend {
  const order: PdfLine[] = [
    "PURCHASE ORDER",
    "Synthetic demo data",
    "",
    [
      { x: 56, words: "PO Number:" },
      { x: 150, words: numberOf("PO") },
    ],
    [
      { x: 56, words: "Customer:" },
      { x: 150, words: "Vellamar Network Stores" },
    ],
    [
      { x: 56, words: "Currency:" },
      { x: 150, words: "USD" },
    ],
    "",
    rowOf("Part Number", "Description", "Quantity", "Unit Price", "Amount"),
    rowOf("SYN-KB-1", "Synthetic keyboard", "10", "5.00", "50.00"),
    rowOf("SYN-MS-2", "Synthetic mouse", "20", "3.00", "60.00"),
    rowOf("SYN-HB-3", "Synthetic hub", "30", "7.00", "210.00"),
    ...Array.from({ length: 20 }, () => ""),
    [
      { x: 420, words: "Total:" },
      { x: 500, words: "320.00" },
    ],
  ];
  const terms = Array.from({ length: pages - 1 }, (_, at): PdfLine[] => [
    `Terms of the buyer, sheet ${String(at + 2)} of ${String(pages)}`,
    "Synthetic demo data",
    "",
    ...Array.from(
      { length: 24 },
      (__, line) =>
        `${String(at + 1)}.${String(line + 1)} The goods are packed as agreed, and each box names its order.`,
    ),
  ]);
  return {
    name: "customer order with terms.pdf",
    mimeType: "application/pdf",
    buffer: madePdf([order, ...terms], sizes),
  };
}

const sheetOf = (
  name: string,
  rows: readonly (readonly string[])[],
): FileToSend => ({
  name,
  mimeType: "text/csv",
  buffer: Buffer.from(rows.map((row) => row.join(",")).join("\r\n")),
});

/** A packing list for PO-4501 in a spreadsheet, with the parts SYN-A1 and SYN-B2. */
export const packingListSheet = (name = "packing list.csv"): FileToSend =>
  sheetOf(name, [
    ["PACKING LIST"],
    ["Packing list number", numberOf("PL")],
    ["PO number", "PO-4501"],
    ["Synthetic demo data"],
    ["Part number", "Description", "Qty", "Cartons"],
    ["SYN-A1", "Demo cable", "10", "2"],
    ["SYN-B2", "Demo switch", "7", "1"],
    ["Total quantity", "17"],
  ]);

/** A file whose type a person confirms as it was read. Its fields wait for a decision. */
async function storeTyped(page: Page, file: FileToSend): Promise<string> {
  await page.goto("/upload");
  await page.locator('input[type="file"]').setInputFiles(file);
  await page
    .getByRole("radio", { name: "Synthetic demo data: I made this file" })
    .click();
  await pressRead(page);
  await confirmType(page);
  return addressOnceRead(page);
}

/** A proforma invoice of the demo folder. Its name says nothing of whose paper it is, so the page has to. */
export const storeDemoInvoice = async (
  page: Page,
  fileName: string,
): Promise<string> =>
  storeTyped(page, await demoPaper(fileName, "scan 0061.pdf"));

/** A packing list in a spreadsheet. */
export const storePackingList = (page: Page): Promise<string> =>
  storeTyped(page, packingListSheet());

/**
 * A proforma invoice in a spreadsheet that names neither who sent it nor who
 * gets it, so the page has to ask a person who gets paid.
 */
export const storeProformaInvoice = (
  page: Page,
  name: string,
): Promise<string> =>
  storeTyped(
    page,
    sheetOf(name, [
      ["PROFORMA INVOICE"],
      ["PI No", numberOf("PI")],
      ["PO No", "PO-4502"],
      ["Currency", "USD"],
      ["Synthetic demo data"],
      ["Part Number", "Description", "Quantity", "Unit Price", "Amount"],
      ["SYN-KB-1", "Synthetic keyboard", "10", "5.00", "50.00"],
      ["Total", "", "", "", "50.00"],
    ]),
  );
