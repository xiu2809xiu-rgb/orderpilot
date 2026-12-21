import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { COOKIES, DOCUMENT_HEADERS, HEADERS } from "@orderpilot/shared";
import {
  apiUrl,
  checkPage,
  expect,
  expectRefused,
  signInAs,
  test,
} from "../src/index.js";
import { ORIGIN } from "../src/env.js";

// #524 (ADR 0094): the Documents page lists a person's own uploads, and only
// theirs. The upload is sent from a fresh sign-in, so it counts against that
// sign-in's own limit and never the stored Support session's 10 an hour that
// the other document specs share.

const DEMO_PDF = path.resolve(
  import.meta.dirname,
  "../../web/public/demo-documents/po-boxed-so-0102.pdf",
);

test("a Support visitor finds their own upload on the Documents page, opens its review page, and the next visitor does not see it", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const name = `end to end documents ${randomUUID()}.pdf`;
  const original = await readFile(DEMO_PDF);
  // A comment after the end marker makes the file one the server has not seen.
  const body = Buffer.concat([
    original,
    Buffer.from(`\n% end-to-end documents page ${randomUUID()}\n`),
  ]);
  await signInAs(page, "SUPPORT", { fresh: true });
  const cookies = await page.context().cookies();
  const csrf = cookies.find(({ name: n }) => n === COOKIES.csrf)?.value;
  expect(csrf, "the sign-in sets the CSRF cookie").toBeTruthy();
  const sent = await page.request.post(apiUrl("/documents"), {
    data: body,
    headers: {
      Origin: ORIGIN,
      [HEADERS.csrf]: csrf ?? "",
      "Content-Type": "application/pdf",
      [DOCUMENT_HEADERS.fileName]: encodeURIComponent(name),
      [DOCUMENT_HEADERS.syntheticAttested]: "true",
    },
  });
  expect(sent.status()).toBe(202);

  await page.goto("/documents");
  const link = page.getByRole("link", { name, exact: true });
  await expect(link).toBeVisible();
  const row = page.getByRole("row").filter({ has: link });
  await expect(row.getByText("PDF", { exact: true })).toBeVisible();
  // Reading may still be running, so the state is any of the six words.
  await expect(
    row.getByText(
      /^(Uploaded|Reading|Needs review|Confirmed|Unsupported|Failed)$/,
    ),
  ).toBeVisible();
  await checkPage(page);

  await link.click();
  await page.waitForURL((url) => {
    return url.pathname === "/upload" && url.searchParams.has("document");
  });

  // The next visitor of the same role has a sign-in of their own.
  await signInAs(page, "SUPPORT", { fresh: true });
  await page.goto("/documents");
  await expect(page.getByText("No documents yet")).toBeVisible();
  await expect(page.getByRole("link", { name, exact: true })).toHaveCount(0);
  await checkPage(page);
});

test("the system admin is refused the page and the list", async ({ page }) => {
  await signInAs(page, "SYSTEM_ADMIN");
  await page.goto("/documents");
  await expect(
    page.getByText("You do not have access", { exact: true }),
  ).toBeVisible();
  await checkPage(page);
  await expectRefused("SYSTEM_ADMIN", "GET", "/documents");
});
