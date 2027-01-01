import type { Page } from "@playwright/test";
import {
  checkPage,
  decideType,
  deleteUpload,
  demoPaper,
  expect,
  expectNoAxeFaults,
  packingListSheet,
  putInCabinet,
  sendDocument,
  signInAs,
  test,
  untilQuiet,
} from "../src/index.js";

// Spark finds a person's own uploads (#235, ADR 0133): by the number on a
// paper, by a part number with a mistake in it, and by what still waits for a
// person. For the papers of an order it offers that order's page. The list
// under an answer, the line that says "only comes close" and the button to all
// of them come from the server's record. The Mock AI answers, so no model and
// no key are involved. Each test signs in afresh, so it has uploads and a limit
// of questions of its own.

const ORDER = "scan 0115.pdf";
const PACKED = "packing list.csv";

const sparkOf = (page: Page) => page.getByRole("dialog", { name: "Spark" });

/** Signs in as Support with a customer's PO and a packing list among the uploads, and opens Spark on Home. */
async function withTwoPapers(page: Page) {
  await signInAs(page, "SUPPORT", { fresh: true });
  const order = await putInCabinet(
    page,
    await demoPaper("po-table-so-0115.pdf", ORDER),
  );
  const packed = await putInCabinet(
    page,
    packingListSheet(PACKED),
    "PACKING_LIST",
  );
  await openSpark(page);
  return { order, packed };
}

async function openSpark(page: Page): Promise<void> {
  await page.goto("/");
  await page.getByRole("button", { name: "Spark", exact: true }).click();
  await expect(sparkOf(page)).toBeVisible();
}

/** Asks Spark, and returns the part of the conversation that holds the answer. */
async function ask(page: Page, question: string) {
  const field = sparkOf(page).getByRole("textbox", { name: "Ask Spark" });
  await field.fill(question);
  await field.press("Enter");
  const answer = sparkOf(page)
    .getByRole("listitem")
    .filter({ has: page.getByText(`You said: ${question}`, { exact: true }) });
  await expect(answer.getByText(/Mock AI$/)).toBeVisible({
    timeout: 30_000,
  });
  return answer;
}

/** The files behind the newest list under an answer and behind the Documents page, read in one moment. */
const bothLists = (page: Page) =>
  page.evaluate(() => {
    const filesIn = (part: Element | undefined | null) =>
      [...(part?.querySelectorAll("a[title]") ?? [])].map((link) =>
        link.getAttribute("title"),
      );
    const found = document.querySelectorAll(
      '[data-spark-panel] ul[aria-label="Documents found"]',
    );
    return {
      spark: filesIn([...found].at(-1)),
      page: filesIn(document.querySelector("main tbody")),
    };
  });

test("Support finds a paper by its number and by a mistyped part, and a row opens it beside Spark", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const { packed } = await withTwoPapers(page);

  await test.step("by the number on it, as people write it", async () => {
    for (const question of ["Find PO-BD-4898", "the customer PO for po4898"]) {
      const answer = await ask(page, question);
      await expect(
        answer
          .getByRole("list", { name: "Documents found" })
          .getByRole("listitem"),
      ).toHaveText([
        "PO-BD-4898 Customer PO, Meghora Distribution Ltd Read by AI",
      ]);
      await expect(answer.getByText(/only comes? close/)).toHaveCount(0);
    }
  });

  const near = sparkOf(page).getByRole("list", {
    name: "This one only comes close.",
  });
  await test.step("by a part number with a mistake in it, which is said to only come close", async () => {
    // Alone in its conversation, so that axe can judge every word of it at once.
    await sparkOf(page)
      .getByRole("button", { name: "New conversation" })
      .click();
    const answer = await ask(page, "Which documents have part SYN-B3?");
    await expect(
      answer.getByText("I found no document for SYN-B3.", { exact: true }),
    ).toBeVisible();
    await expect(
      answer.getByText("This one only comes close.", { exact: true }),
    ).toBeVisible();
    await expect(near.getByRole("listitem")).toHaveText([
      /^PL-[0-9a-f]{8}\s+Packing list for PO-4501\b.*\s+Part SYN-B2\s+Read by AI$/,
    ]);
    await untilQuiet(page);
    await expectNoAxeFaults(page, "[data-spark-panel]", near);
  });

  await test.step("the row opens it, and Spark stays with its answer", async () => {
    const row = near.getByRole("link");
    await row.click();
    await expect(page).toHaveURL(`/upload?document=${packed}`);
    await expect(
      page.locator("#main").getByText(PACKED, { exact: true }).first(),
    ).toBeVisible();
    await expect(row).toBeVisible();
    await expect(row).toBeFocused();
    await checkPage(page);
  });
});

test("two numbers are two searches, and the app says above each list which one it was for", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await withTwoPapers(page);
  const answer = await ask(page, "Find PO-4501 and PO-BD-4889");
  const words = (text: string) => answer.getByText(text, { exact: true });
  await expect(
    words(
      "I found this document for PO-4501. I found no document for PO-BD-4889. No order has PO-BD-4889 either.",
    ),
  ).toBeVisible();

  const listOf = (name: string) =>
    answer.getByRole("list", { name, exact: true });
  const close = listOf("PO-BD-4889 This one only comes close.");
  await expect(listOf("PO-4501").getByRole("listitem")).toHaveText([
    /^PL-[0-9a-f]{8}\s+Packing list for PO-4501\b/,
  ]);
  // One pair of digits changed places. The PO it comes close to is there.
  await expect(close.getByRole("listitem")).toHaveText([
    "PO-BD-4898 Customer PO, Meghora Distribution Ltd Read by AI",
  ]);
  for (const above of ["PO-4501", "PO-BD-4889", "This one only comes close."]) {
    await expect(words(above)).toBeVisible();
  }
  await expect(listOf("Documents found")).toHaveCount(0);
  await untilQuiet(page);
  await expectNoAxeFaults(page, "[data-spark-panel]", close);
});

test("the button opens the same papers in the same order, and a row still leads somewhere when its paper has changed or is gone", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const { order, packed } = await withTwoPapers(page);
  const answer = await ask(page, "Which of my documents need checking?");
  const rowOf = (file: string) => answer.getByTitle(file, { exact: true });

  await test.step("the same search on the Documents page", async () => {
    await answer.getByRole("link", { name: "Open all 2 in Documents" }).click();
    await expect(page).toHaveURL("/documents?state=needs_review");
    const both = [PACKED, ORDER];
    await expect
      .poll(() => bothLists(page))
      .toEqual({ spark: both, page: both });
  });

  await test.step("a paper that is another kind by now opens as what it is", async () => {
    await decideType(page, packed, "SALES_INVOICE");
    await rowOf(PACKED).click();
    await expect(page).toHaveURL(`/upload?document=${packed}`);
    await expect(
      page
        .getByRole("region", { name: "Document type" })
        .getByText("Invoice", { exact: true })
        .first(),
    ).toBeVisible();
  });

  await test.step("a paper that is gone says so, and how to go on", async () => {
    await deleteUpload(page, order);
    await rowOf(ORDER).click();
    await expect(page).toHaveURL(`/upload?document=${order}`);
    await expect(
      page.getByText("This upload was removed, or it is not one of yours.", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Add another file" }),
    ).toBeVisible();
    await expect(sparkOf(page)).toBeVisible();
  });
});

test("somebody who uploads nothing is led to the papers of the order with that PO number", async ({
  page,
}) => {
  await signInAs(page, "WAREHOUSE", { fresh: true });
  await openSpark(page);
  const answer = await ask(page, "The packing list for PO-BD-4380");
  await expect(
    answer.getByText(
      "Order SO-0041 has that PO number, and any papers it has are on its Documents tab.",
      { exact: true },
    ),
  ).toBeVisible();
  const button = answer.getByRole("link", {
    name: "Open order SO-0041, Documents",
    exact: true,
  });
  await expect(button).toBeVisible();
  await untilQuiet(page);
  await expectNoAxeFaults(page, "[data-spark-panel]", button);

  await button.click();
  await expect(page).toHaveURL("/orders/SO-0041?tab=documents");
  await expect(page.getByRole("tab", { name: /^Documents/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(
    page.locator(".od-doc").filter({ hasText: "PL-0041" }),
  ).toBeVisible();
  await expect(button).toBeVisible();
});

test.describe("on a phone", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test("a row takes a finger, the name of a file that is one long word breaks in it, and a tap goes to the paper", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const name = `purchase_order_scan_${"0123456789".repeat(5)}.pdf`;
    await signInAs(page, "SUPPORT", { fresh: true });
    const id = await sendDocument(
      page,
      await demoPaper("po-letter-so-0120-scanned.pdf", name),
    );
    await openSpark(page);
    await ask(page, "Which uploads do I have?");
    const row = sparkOf(page).getByRole("link", { name });
    await expect(row).toBeVisible();
    const measured = await row.evaluate((link) => {
      const thread = link.closest("ol");
      if (!thread) throw new Error("the row stands in no conversation");
      const words = document.createRange();
      words.selectNodeContents(link);
      return {
        height: link.getBoundingClientRect().height,
        over:
          words.getBoundingClientRect().right -
          thread.getBoundingClientRect().right,
        sideways: thread.scrollWidth - thread.clientWidth,
      };
    });
    expect(measured.height).toBeGreaterThanOrEqual(44);
    expect(measured.over).toBeLessThanOrEqual(0);
    expect(measured.sideways).toBeLessThanOrEqual(0);

    await row.tap();
    await expect(page).toHaveURL(`/upload?document=${id}`);
    await expect(sparkOf(page)).toBeHidden();
    await expect(page.locator("#main")).toBeFocused();
  });
});
