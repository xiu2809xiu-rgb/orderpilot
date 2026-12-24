import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  orderAttachmentListResponseSchema,
  salesOrderListSchema,
  salesOrderResponseSchema,
  type CreateSalesOrderBody,
} from "@orderpilot/shared";
import { COOKIES, HEADERS } from "@orderpilot/shared";
import {
  apiUrl,
  callAs,
  checkPage,
  expect,
  signInAs,
  test,
} from "../src/index.js";
import { ORIGIN } from "../src/env.js";

// #656: Support attaches a file to a saved draft from the form's footer. The
// file goes through the upload route (with the statement that it is synthetic
// demo data) and is then linked to the order. A role that did not upload it
// reads that a file is attached, and nothing that names it.

const DEMO_PDF = path.resolve(
  import.meta.dirname,
  "../../web/public/demo-documents/po-boxed-so-0102.pdf",
);
const PO_NUMBER = "E2E-ATTACH";
const FILE_NAME = "delivery note - attached later.pdf";

/** Today on Singapore's calendar, as the form's date fields hold it. */
function todayInSingapore(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Singapore" });
}

/** Voids every live draft of this spec's PO number, so a rerun starts clean. */
async function voidLeftovers(): Promise<void> {
  const found = await callAs(
    "SUPPORT",
    "GET",
    `/orders?search=${PO_NUMBER}&captureState=draft`,
  );
  expect(found.status).toBe(200);
  for (const row of salesOrderListSchema.parse(found.body).data) {
    const detail = await callAs("SUPPORT", "GET", `/orders/${row.orderNo}`);
    const { version } = salesOrderResponseSchema.parse(detail.body).data;
    const voided = await callAs(
      "SUPPORT",
      "POST",
      `/orders/${row.orderNo}/void`,
      {
        version,
        reason: "E2E clean-up of a leftover",
      },
    );
    expect(voided.status).toBe(200);
  }
}

/** The uploads this test made, deleted with the page's own sign-in after it. */
const uploaded: string[] = [];

/**
 * Deletes the uploads under the sign-in that made them: an upload is scoped to
 * its own sign-in, so callAs (another visitor of the role) could not reach it.
 * The delete (ADR 0090) erases the stored file and its text, so a rerun leaves
 * no content behind. It does not free the hourly upload allowance: a deleted
 * upload still counts for a day, which is why the test signs in fresh.
 */
test.afterEach(async ({ page }) => {
  const csrf = (await page.context().cookies()).find(
    ({ name }) => name === COOKIES.csrf,
  )?.value;
  for (const id of uploaded.splice(0)) {
    const res = await page.request.delete(apiUrl(`/documents/${id}`), {
      headers: { Origin: ORIGIN, [HEADERS.csrf]: csrf ?? "" },
    });
    expect(res.status(), "the test's upload is deleted").toBe(200);
  }
  await voidLeftovers();
});
test.beforeEach(voidLeftovers);

test("Support attaches a file to a draft, and another role sees only that a file is attached", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const create = {
    customerNo: "C-0001",
    externalDocumentNo: PO_NUMBER,
    orderDate: todayInSingapore(),
    shipmentDate: null,
    prepaymentPercent: "100",
    lines: [{ itemNo: "I-0001", quantity: "2", unitPrice: "857.00" }],
  } satisfies CreateSalesOrderBody;
  const made = await callAs("SUPPORT", "POST", "/orders", create);
  expect(made.status, "the draft is created").toBe(201);
  const orderNo = salesOrderResponseSchema.parse(made.body).data.orderNo;

  const original = await readFile(DEMO_PDF);
  const buffer = Buffer.concat([
    original,
    Buffer.from(`\n% end-to-end attachment ${randomUUID()}\n`),
  ]);
  // A fresh sign-in has its own upload allowance: the other document specs keep theirs.
  await signInAs(page, "SUPPORT", { fresh: true });
  await page.goto(`/orders/${orderNo}`);

  await test.step("the footer offers Attach and the dialog waits for a file and a statement", async () => {
    const open = page.getByRole("button", { name: "Attach a file" });
    await expect(open).toBeVisible();
    await open.click();
    const dialog = page.getByRole("dialog", {
      name: `Attach a file to ${orderNo}`,
    });
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByRole("button", { name: "Attach", exact: true }),
    ).toHaveAttribute("aria-disabled", "true");
    await checkPage(page);
    await dialog.getByLabel("File to attach").setInputFiles({
      name: FILE_NAME,
      mimeType: "application/pdf",
      buffer,
    });
    await dialog
      .getByRole("radio", { name: "Synthetic demo data: I made this file" })
      .click();
    await dialog.getByRole("button", { name: "Attach", exact: true }).click();
    await expect(dialog).toBeHidden({ timeout: 30_000 });
  });

  await test.step("the footer and the Documents tab list the file, with a link for its uploader", async () => {
    const link = page.getByRole("link", { name: FILE_NAME });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute(
      "href",
      /^\/upload\?document=[0-9a-f-]{36}$/,
    );
    const id = (await link.getAttribute("href"))?.split("=")[1];
    if (id) uploaded.push(id);
    await page.getByRole("tab", { name: /^Documents/ }).click();
    await expect(
      page
        .getByRole("tabpanel", { name: /^Documents/ })
        .getByText(/, attached /),
    ).toBeVisible();
    await checkPage(page);
  });

  await test.step("the server holds one link, with the file named for its uploader only", async () => {
    const list = await callAs(
      "SUPPORT",
      "GET",
      `/orders/${orderNo}/attachments`,
    );
    expect(list.status).toBe(200);
    // callAs signs in as another visitor of the role: the name is not theirs.
    const rows = orderAttachmentListResponseSchema.parse(list.body).data;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      mine: false,
      documentId: null,
      fileName: null,
    });
  });

  await test.step("Warehouse reads that a file is attached and not its name", async () => {
    const context = await browser.newContext({ reducedMotion: "reduce" });
    try {
      const other = await context.newPage();
      await signInAs(other, "WAREHOUSE", { fresh: true });
      await other.goto(`/orders/${orderNo}`);
      await expect(
        other.getByRole("heading", { level: 1, name: orderNo }),
      ).toBeVisible();
      await other.getByRole("tab", { name: /^Documents/ }).click();
      await expect(other.getByText("An attached file").first()).toBeVisible();
      await expect(other.getByText(FILE_NAME)).toHaveCount(0);
      await expect(
        other.getByRole("button", { name: "Attach a file" }),
      ).toHaveCount(0);
    } finally {
      await context.close();
    }
  });
});
