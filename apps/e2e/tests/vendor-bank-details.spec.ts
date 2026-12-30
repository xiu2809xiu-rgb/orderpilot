import type { Locator, Page } from "@playwright/test";
import {
  callAs,
  checkPage,
  closeHoldsOf,
  decideTheFields,
  expect,
  expectRefused,
  keepTheRecord,
  openHoldsOf,
  signInAs,
  storeDemoInvoice,
  test,
  vendorDenies,
  type BankHold,
} from "../src/index.js";

// E2E #4, the step with the bank details (#633, ADR 0113, ADR 0050). A vendor's
// proforma invoice for one of Spectra's purchase orders is a demo paper twice:
// with the account on the vendor's record, and with another. Support says whose
// paper it is and confirms it. The other account puts the vendor's payments on
// hold, and that takes Finance and a second approver to end. No page shows them
// a hold yet, so their steps go through the API, and they keep what is on record.

const VENDOR = { no: "V-0003", name: "Quenby Origin Works" } as const;

// Both tests open or look for the holds of one vendor, so one waits for the other.
test.describe.configure({ mode: "serial" });

test.beforeEach(async () => {
  test.slow();
  await closeHoldsOf(VENDOR.no);
});

/** Support uploads the paper and says that it is the vendor's. Gives the card that says who gets paid. */
async function sayWhoseItIs(page: Page, fileName: string): Promise<Locator> {
  // A new sign-in has ten uploads an hour of its own.
  await signInAs(page, "SUPPORT", { fresh: true });
  await storeDemoInvoice(page, fileName);
  const card = page.getByRole("region", { name: "Who gets paid" });
  await expect(
    card.getByText(
      "This page bills Spectra, so it is a vendor's proforma invoice.",
    ),
  ).toBeVisible();
  await card
    .getByRole("button", { name: `Use vendor ${VENDOR.no} ${VENDOR.name}` })
    .click();
  await card.getByRole("button", { name: "Save who gets paid" }).click();
  return card;
}

/** Decides what needs a person, and confirms. The paper prints every field, so none has to be typed. */
async function confirmTheDocument(page: Page): Promise<void> {
  await decideTheFields(page, (label) => {
    throw new Error(
      `The paper prints this field, so it was not read: ${label}`,
    );
  });
  await page.getByRole("button", { name: "Confirm the document" }).click();
  await expect(
    page.getByRole("heading", { name: "Confirmed by you" }),
  ).toBeFocused();
}

/** The details that differ on a hold, before and after, as the person who asked may see them. */
const changesOn = (hold: BankHold | undefined) =>
  hold?.fields
    .filter(({ differs }) => differs)
    .map(({ field, before, after }) => [field, before.value, after.value]);

test("a vendor's proforma invoice with another account holds its payments until Finance and a second approver have dealt with it", async ({
  page,
}) => {
  const card = await sayWhoseItIs(page, "vendor-pi-po-0061-other-account.pdf");

  // The page bills Spectra, so Spectra is its customer, and nothing says that this is wrong.
  const fields = page.getByRole("group", { name: "Fields found" });
  await expect(
    fields.getByRole("button", {
      name: /^Customer name \(Page 1\) Spectra Demo Pte Ltd /,
    }),
  ).toBeVisible();
  await expect(
    fields.getByText("It names the supplier, not a customer."),
  ).toHaveCount(0);

  // Said before the confirm, and nothing is held yet: a wrong pick harms nobody.
  await expect(card.getByText("Different bank details")).toBeVisible();
  await expect(
    card.getByText(
      /^The account number and IBAN are not the ones on record for this vendor\./,
    ),
  ).toBeVisible();
  expect(await openHoldsOf(VENDOR.no)).toEqual([]);

  await confirmTheDocument(page);
  await expect(card.getByText("Payments on hold")).toBeVisible();
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.reload();
    await expect(card.getByText("Payments on hold")).toBeVisible();
    await checkPage(page);
  }

  const [hold, ...others] = await openHoldsOf(VENDOR.no);
  if (!hold) throw new Error("The payments of the vendor are not on hold.");
  expect(others).toEqual([]);
  expect(hold.sourceRef).toBe("QOW-PI-0061");
  // Finance compares the last four. The Warehouse has no part in it, and sees which details changed and no digit.
  expect(changesOn(hold)).toEqual([
    ["bankAccountNo", "****0003", "****7702"],
    ["iban", "****0003", "****7702"],
  ]);
  const [seenByWarehouse] = await openHoldsOf(VENDOR.no, "WAREHOUSE");
  expect(changesOn(seenByWarehouse)).toEqual([
    ["bankAccountNo", null, null],
    ["iban", null, null],
  ]);

  // Support, who reported the change, says nothing about it, and neither of the two can do both steps.
  await expectRefused("SUPPORT", ...vendorDenies(hold));
  await expectRefused("APPROVER", ...vendorDenies(hold));
  await expectRefused("FINANCE", ...keepTheRecord(hold));
  // Nor does the approver close it before Finance has asked the vendor.
  await expectRefused("APPROVER", ...keepTheRecord(hold));

  expect((await callAs("FINANCE", ...vendorDenies(hold))).status).toBe(200);
  expect(await openHoldsOf(VENDOR.no)).toHaveLength(1);
  expect((await callAs("APPROVER", ...keepTheRecord(hold))).status).toBe(200);
  expect(await openHoldsOf(VENDOR.no)).toEqual([]);

  // The paper still names another account, and the payments wait no longer.
  await page.reload();
  await expect(card.getByText("Different bank details")).toBeVisible();
  await expect(card.getByText("Payments on hold")).toHaveCount(0);
});

test("the same proforma invoice with the account on record holds nothing", async ({
  page,
}) => {
  const card = await sayWhoseItIs(page, "vendor-pi-po-0061.pdf");
  await expect(card.getByText("Same bank details")).toBeVisible();
  await confirmTheDocument(page);
  expect(await openHoldsOf(VENDOR.no)).toEqual([]);
  await page.reload();
  await expect(card.getByText("Same bank details")).toBeVisible();
  await expect(card.getByText("Payments on hold")).toHaveCount(0);
});
