import type { Page } from "@playwright/test";
import {
  demoPaper,
  expect,
  putInCabinet,
  sendDocument,
  signInAs,
  untilQuiet,
} from "../src/index.js";
import { test } from "../src/picture.js";

// What Spark finds among a person's own uploads (#235): five of nine papers
// and the button to all of them, one by its number, several that only come
// close to a mistyped part number, the two lists of two numbers, one paper that
// was found and read, and nothing that matches. Then the papers of an order,
// which are no uploads, and what somebody without an upload is told.

/** Nine papers of a new sign-in: read, waiting for their type, and one that is a picture. */
async function fillUploads(page: Page): Promise<void> {
  await signInAs(page, "SUPPORT", { fresh: true });
  const put = async (
    paper: string,
    name: string,
    type?: Parameters<typeof putInCabinet>[2],
  ) => putInCabinet(page, await demoPaper(`${paper}.pdf`, name), type);

  await put("invoice-so-0001", "invoice galvera.pdf", "SALES_INVOICE");
  await put("vendor-pi-po-0061", "quenby proforma.pdf", "PROFORMA_INVOICE");
  await put("po-table-so-0041", "shitalvi po.pdf");
  await put("pl-so-0041-mismatch", "packing list 0041.pdf", "PACKING_LIST");
  await put("pi-so-0063", "scan0042.pdf");
  await put("pl-so-0026", "packing list 0026.pdf", "PACKING_LIST");
  await sendDocument(
    page,
    await demoPaper(
      "po-letter-so-0120-scanned.pdf",
      "20261218_scan_of_a_purchase_order_from_the_front_desk.pdf",
    ),
  );
  await put("po-boxed-so-0102", "vellamar po.pdf");
  await put("pi-so-0051", "dambera proforma.pdf", "PROFORMA_INVOICE");
}

const sparkOf = (page: Page) => page.getByRole("dialog", { name: "Spark" });

async function openSpark(page: Page): Promise<void> {
  await page.goto("/");
  await page.getByRole("button", { name: "Spark", exact: true }).click();
  await expect(sparkOf(page)).toBeVisible();
  await untilQuiet(page);
}

/** Asks one question in a conversation of its own, and waits for all that stands under the answer. */
async function ask(page: Page, question: string, shows: string | RegExp) {
  const again = sparkOf(page).getByRole("button", { name: "New conversation" });
  if (await again.isVisible()) await again.click();
  const field = sparkOf(page).getByRole("textbox", { name: "Ask Spark" });
  await field.fill(question);
  await field.press("Enter");
  await expect(sparkOf(page).getByText(shows).first()).toBeVisible();
  await untilQuiet(page);
  await page.mouse.move(1, 1);
}

for (const { size, use } of [
  { size: "1440", use: { viewport: { width: 1440, height: 900 } } },
  {
    size: "390",
    use: {
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    },
  },
]) {
  test.describe(size, () => {
    test.use(use);

    test("what Spark finds among nine uploads", async ({ page, picture }) => {
      test.setTimeout(300_000);
      await fillUploads(page);
      await openSpark(page);

      await ask(page, "Which uploads do I have?", /^Open all 9 in Documents$/);
      await picture(`spark-found-many-${size}`);

      await ask(page, "The packing list for PO-AE-4275", /^PL-0026$/);
      await picture(`spark-found-one-${size}`);

      await ask(
        page,
        "Which documents have part DS-2CDZZ0189-I?",
        /^These only come close\.$/,
      );
      await picture(`spark-found-close-${size}`);

      // Two digits of the second number have changed places.
      await ask(
        page,
        "The packing lists for PO-AE-4275 and PO-BD-4830",
        /^This one only comes close\.$/,
      );
      await picture(`spark-found-two-${size}`);

      await ask(
        page,
        "What does the packing list for PO-AE-4275 say?",
        /^Show page 1$/,
      );
      await picture(`spark-found-read-${size}`);

      await ask(page, "Find the invoice for PO-LK-7731", /^I found no /);
      await picture(`spark-found-none-${size}`);

      // One person may ask six questions a minute, and this is the seventh.
      await page.waitForTimeout(61_000);
      await ask(page, "The papers of SO-0006", /^Open order SO-0006, /);
      await picture(`spark-found-order-${size}`);
    });

    test("no upload to look through", async ({ page, picture }) => {
      await signInAs(page, "SUPPORT", { fresh: true });
      await openSpark(page);
      await ask(
        page,
        "Which of my documents need checking?",
        /^Open the Upload page$/,
      );
      await picture(`spark-found-no-upload-${size}`);
    });

    test("the papers of an order, for somebody who uploads nothing", async ({
      page,
      picture,
    }) => {
      await signInAs(page, "WAREHOUSE", { fresh: true });
      await openSpark(page);
      await ask(
        page,
        "The packing list for PO-BD-4380",
        /^Open order SO-0041, /,
      );
      await picture(`spark-found-order-no-uploads-${size}`);
    });
  });
}
