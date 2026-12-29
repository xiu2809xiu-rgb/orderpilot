import { randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import { decideTheFields } from "./decide-fields.js";
import { chooseOrder } from "./long-waits.js";

// Documents that are stored and read, so that a test can open the page they
// lead to. Each returns its address. One sign-in may send ten files an hour.

const READ_WITHIN_MS = 45_000;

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
function typedFor(label: string): string {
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

/** A new one each time: sent twice, it would come back as already stored. */
const packingList = () =>
  [
    ["PACKING LIST"],
    ["Packing list number", `PL-${randomUUID().slice(0, 8)}`],
    ["PO number", "PO-4501"],
    ["Synthetic demo data"],
    ["Part number", "Description", "Qty", "Cartons"],
    ["SYN-A1", "Demo cable", "10", "2"],
    ["SYN-B2", "Demo switch", "7", "1"],
    ["Total quantity", "17"],
  ]
    .map((row) => row.join(","))
    .join("\r\n");

/** A packing list in a spreadsheet. Its fields, which a person decided it has, wait for a decision. */
export async function storePackingList(page: Page): Promise<string> {
  await page.goto("/upload");
  await page.locator('input[type="file"]').setInputFiles({
    name: "packing list.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(packingList()),
  });
  await page
    .getByRole("radio", { name: "Synthetic demo data: I made this file" })
    .click();
  await pressRead(page);
  await confirmType(page);
  return addressOnceRead(page);
}
