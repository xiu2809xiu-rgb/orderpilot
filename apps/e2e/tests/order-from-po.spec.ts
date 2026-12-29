import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  salesOrderListSchema,
  salesOrderResponseSchema,
} from "@orderpilot/shared";
import {
  apiUrl,
  callAs,
  checkPage,
  decideTheFields,
  expect,
  holdButton,
  holdDown,
  signInAs,
  test,
} from "../src/index.js";

// P-55 (#150): an order made from a confirmed PO. Support uploads the demo PO,
// confirms it, presses Create order, picks the customer the PO only names,
// saves, and finds the draft and the document pointing at each other. A role
// that may not create orders is refused by the server, and a role that did not
// upload the file sees that the order was made from a customer PO and nothing
// that names the file or the person.

const DEMO_PDF = path.resolve(
  import.meta.dirname,
  "../../web/public/demo-documents/po-boxed-so-0102.pdf",
);
const PO_NUMBER = "PO-IN-4807";
const CUSTOMER_NO = "C-0036";
const FILE_NAME = "customer order - from the PO.pdf";

/** What to type for a field that has no Confirm, by the words of its name. */
function typedFor(label: string): string {
  if (label.includes("date")) return "2026-12-01";
  if (label.includes("currency")) return "USD";
  if (label.includes("quantity")) return "12";
  if (/price|amount|total|subtotal|tax|freight/.test(label)) return "10.00";
  return "Checked by a person";
}

/** Voids every live draft of this customer and PO number, so a retry starts clean. */
async function voidLeftovers(): Promise<void> {
  const found = await callAs(
    "SUPPORT",
    "GET",
    `/api/v1/orders?search=${PO_NUMBER}&customerNo=${CUSTOMER_NO}&captureState=draft`,
  );
  expect(found.status).toBe(200);
  for (const row of salesOrderListSchema.parse(found.body).data) {
    const detail = await callAs(
      "SUPPORT",
      "GET",
      `/api/v1/orders/${row.orderNo}`,
    );
    const { version } = salesOrderResponseSchema.parse(detail.body).data;
    const voided = await callAs(
      "SUPPORT",
      "POST",
      `/api/v1/orders/${row.orderNo}/void`,
      { version, reason: "E2E clean-up of a leftover" },
    );
    expect(voided.status).toBe(200);
  }
}

test.beforeEach(voidLeftovers);

test("Support makes an order from a confirmed PO, and another role sees only that it was made from a customer PO", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const original = await readFile(DEMO_PDF);
  const buffer = Buffer.concat([
    original,
    Buffer.from(`\n% end-to-end order from a PO ${randomUUID()}\n`),
  ]);
  // A fresh sign-in has its own upload allowance: the other document specs keep theirs.
  await signInAs(page, "SUPPORT", { fresh: true });

  await test.step("upload, read and confirm the PO", async () => {
    await page.goto("/upload");
    await page.locator('input[type="file"]').setInputFiles({
      name: FILE_NAME,
      mimeType: "application/pdf",
      buffer,
    });
    await page
      .getByRole("radio", { name: "Synthetic demo data: I made this file" })
      .click();
    await page.getByRole("button", { name: "Read with Spark" }).click();
    const list = page.getByRole("group", { name: "Fields found" });
    await expect(list).toBeVisible({ timeout: 30_000 });
    await page
      .getByRole("region", { name: "Document type" })
      .getByRole("button", { name: "Confirm type" })
      .click();
    await expect(page.getByText(/^Confirmed by you, /).first()).toBeVisible();
    await decideTheFields(page, typedFor);
    await page.getByRole("button", { name: "Confirm the document" }).click();
    await expect(
      page.getByRole("heading", { name: "Confirmed by you" }),
    ).toBeFocused();
  });

  const create = page.getByRole("link", { name: "Create order" });
  await expect(create).toBeVisible();
  const documentId =
    new URL(
      (await create.getAttribute("href")) ?? "",
      "http://x",
    ).searchParams.get("document") ?? "";
  expect(documentId).toMatch(/^[0-9a-f-]{36}$/);

  await test.step("Create order opens the form seeded from the PO", async () => {
    await create.click();
    // Exactly: the card of the page before has the file's name, which ends alike.
    const panel = page.getByRole("region", {
      name: "From the PO",
      exact: true,
    });
    await expect(panel).toBeVisible({ timeout: 30_000 });
    await expect(
      page.getByRole("textbox", { name: /Customer PO number/ }),
    ).toHaveValue(PO_NUMBER);
    await expect(
      page.getByRole("textbox", { name: /Customer PO number/ }),
    ).toHaveAttribute("readonly", "");
    await expect(panel.getByText(/^Matched to I-\d+/)).toHaveCount(2);
    await checkPage(page);

    await page
      .getByRole("button", {
        name: "Use customer C-0036 Vellamar Network Stores",
      })
      .click();
    await expect(page.getByText("Chosen")).toBeVisible();
  });

  let orderNo = "";
  await test.step("Save lands on the draft, which points back at the file", async () => {
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page).toHaveURL(/\/orders\/SO-\d{8}-\d{4}$/);
    orderNo = new URL(page.url()).pathname.split("/").pop() ?? "";
    const back = page.getByRole("link", { name: `Made from ${FILE_NAME}` });
    await expect(back).toBeVisible();
    await expect(back).toHaveAttribute(
      "href",
      `/upload?document=${documentId}`,
    );
  });

  await test.step("the document names its order and cannot be reopened", async () => {
    await page.getByRole("link", { name: `Made from ${FILE_NAME}` }).click();
    await expect(
      page.getByText(`Order ${orderNo} was made from it.`),
    ).toBeVisible({ timeout: 30_000 });
    await expect(
      page.getByRole("link", { name: `Open order ${orderNo}` }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Reopen" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Create order" })).toHaveCount(
      0,
    );
    await checkPage(page);
  });

  await test.step("Warehouse may not use the seed, and reads the order without the file", async () => {
    const context = await browser.newContext({ reducedMotion: "reduce" });
    try {
      const other = await context.newPage();
      await signInAs(other, "WAREHOUSE", { fresh: true });
      const seed = await other.request.get(
        apiUrl(`/api/v1/orders/from-document/${documentId}`),
      );
      expect(seed.status()).toBe(403);
      await other.goto(`/orders/${orderNo}`);
      await expect(
        other.getByRole("heading", { level: 1, name: orderNo }),
      ).toBeVisible();
      // A read-only role has no form footer: the Documents tab holds the source.
      await other.getByRole("tab", { name: /^Documents/ }).click();
      await expect(
        other.getByText("Made from a customer PO").first(),
      ).toBeVisible();
      await expect(other.getByText(FILE_NAME)).toHaveCount(0);
      await expect(other.getByRole("link", { name: /^Made from/ })).toHaveCount(
        0,
      );
    } finally {
      await context.close();
    }
  });

  await test.step("the draft is voided, so a rerun starts clean", async () => {
    await page.goto(`/orders/${orderNo}`);
    await page.getByRole("button", { name: "Void", exact: true }).click();
    await page.getByRole("textbox", { name: /Reason/ }).fill("E2E clean-up");
    await holdDown(
      await holdButton(page.getByRole("dialog"), "Hold to void order"),
    );
    await expect(page.getByText(`Order ${orderNo} voided`)).toBeVisible();
  });
});
