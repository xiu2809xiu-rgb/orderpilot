import { randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import { chooseOrder } from "./long-waits.js";

// Documents that are stored and read, and that wait for a decision on their
// fields, so that a test can open their page again. Each returns its address.
// One sign-in may send ten files an hour.

const READ_WITHIN_MS = 45_000;

const pressRead = (page: Page) =>
  page.getByRole("button", { name: "Read with Spark" }).click();

async function addressOnceRead(page: Page): Promise<string> {
  await expect(page.getByRole("group", { name: "Fields found" })).toBeVisible({
    timeout: READ_WITHIN_MS,
  });
  return page.url();
}

/** A customer's purchase order, as a PDF. */
export async function storeOrder(page: Page): Promise<string> {
  await chooseOrder(page);
  await pressRead(page);
  return addressOnceRead(page);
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

/** A packing list in a spreadsheet. A person decides its type before its fields are read. */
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
  await page
    .getByRole("region", { name: "Document type" })
    .getByRole("button", { name: "Confirm type" })
    .click({ timeout: READ_WITHIN_MS });
  return addressOnceRead(page);
}
