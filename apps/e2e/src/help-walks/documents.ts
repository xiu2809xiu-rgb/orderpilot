import { expect } from "../fixtures.js";
import { decideTheFields } from "../decide-fields.js";
import type { HelpWalk, HelpWalker } from "../help-walker.js";
import { chooseOrder } from "../long-waits.js";
import {
  storeOrder,
  storeProformaInvoice,
  typedFor,
} from "../stored-documents.js";
import { ask } from "./lookup.js";
import { newDraft } from "./made.js";

const PO = "customer order.pdf";
const PI = "proforma invoice.csv";

/** Reading a file, which is a job of its own. */
const READ = { timeout: 45_000 };

const E2E = "apps/e2e/tests";

/** The document, from the list of the person's own uploads: it goes by its number, and by its file's name in the tooltip. */
async function open(w: HelpWalker, file: string): Promise<void> {
  await w.menu("Documents");
  await w.page.getByTitle(file, { exact: true }).first().click();
}

const thePo = (w: HelpWalker) => w.made("a PO", () => storeOrder(w.page));

export const DOCUMENT_WALKS = {
  "upload-document": {
    as: "SUPPORT",
    async go(w) {
      await w.press("Upload");
      await w.see("Choose files");
      await chooseOrder(w.page, { name: PO });
      await w.see("Synthetic demo data: I made this file");
      await w.press("Read with Spark");
      const found = w.page.getByRole("group", { name: "Fields found" });
      await expect(found).toBeVisible(READ);
      await w.made("a PO", () => Promise.resolve(w.page.url()));
    },
  },
  "file-types": { as: "SUPPORT" },
  "upload-limit": { as: "SUPPORT" },
  "confirm-type": {
    as: "SUPPORT",
    async go(w) {
      await thePo(w);
      await open(w, PO);
      await w.see("Document type", "Confirm type");
      await w.press("Change type");
      await w.see("Save type");
      await w.press("Cancel");
      await w.press("Confirm type");
      await expect(
        w.page.getByText(/^Confirmed by you, /).first(),
      ).toBeVisible();
    },
  },
  "check-fields": {
    as: "SUPPORT",
    async go(w) {
      await thePo(w);
      await open(w, PO);
      await w.see("Requires approval", "Confirm", "Not a line");
      await w.press("Edit");
      await w.see("Save");
      await w.press("Cancel");
      await decideTheFields(w.page, typedFor);
      await w.press("Confirm the document");
      await expect(
        w.page.getByRole("heading", { name: "Confirmed by you" }),
      ).toBeVisible();
    },
  },
  "order-from-po": {
    as: "SUPPORT",
    async go(w) {
      await open(w, PO);
      await w.press("Create order");
      await w.see("From the PO", "Save");
    },
    elsewhere: {
      "apps/web/src/features/orders/SeededOrderPage.save.test.tsx": [
        "I have checked the lines against the PO",
      ],
    },
  },
  payee: {
    as: "SUPPORT",
    async go(w) {
      await w.made("a PI", () => storeProformaInvoice(w.page, PI));
      await open(w, PI);
      await w.see("Who gets paid", "Spectra's own");
      await w.press("A vendor's");
      await w.see("Save who gets paid");
    },
  },
  "reopen-document": {
    as: "SUPPORT",
    async go(w) {
      await open(w, PO);
      await w.press("Reopen");
      await w.see("Confirm the document");
    },
  },
  "delete-upload": {
    as: "SUPPORT",
    async go(w) {
      await open(w, PO);
      await w.press("Delete upload");
      await w.see("Hold to delete");
    },
  },
  "find-upload": {
    as: "SUPPORT",
    async go(w) {
      await w.menu("Documents");
      await w.see("Search");
      await w.press("State");
      await w.seeIn({ inside: w.page.getByRole("option") }, "Needs review");
      await w.page.keyboard.press("Escape");
      await w.press("More filters");
      await w.press("Type");
      await w.seeIn({ inside: w.page.getByRole("option") }, "Packing list");
      // Once for the options, and once for the panel that they stand in.
      await w.page.keyboard.press("Escape");
      await w.page.keyboard.press("Escape");
      await ask(w, "The packing list for PO 4500123");
      await expect(
        w.dialog.getByText(/^I found no packing list for PO 4500123/),
      ).toBeVisible();
    },
  },
  "read-again": {
    as: "SUPPORT",
    go: (w) => w.menu("Documents"),
    elsewhere: { [`${E2E}/document-review-states.spec.ts`]: ["Try again"] },
  },
  "attach-file": {
    as: "SUPPORT",
    async go(w) {
      await w.order(await w.made("a draft", newDraft));
      await w.press("Attach a file");
      await w.seeIn(
        { inside: w.dialog },
        "Choose a file",
        "Synthetic demo data: I made this file",
        "Attach",
      );
    },
  },
  "order-documents": {
    as: "LOGISTICS",
    async go(w) {
      await w.order("SO-0006");
      await w.tab("Documents");
      await ask(w, "The packing list for PO-BD-4380");
      await expect(
        w.dialog.getByRole("link", { name: "Open order SO-0041, Documents" }),
      ).toBeVisible();
    },
  },
  "audit-pack": {
    as: "FINANCE",
    async go(w) {
      await w.menu("Orders");
      await w.press("More");
      await w.press("Audit pack");
      await w.seeIn(
        { inside: w.dialog },
        "Month",
        "Customer",
        "Vendor",
        "Order",
        "Download",
      );
      await w.page.keyboard.press("Escape");
      await w.order("SO-0006");
      await w.tab("Documents");
      await w.see("Audit pack");
    },
  },
} satisfies Partial<Record<string, HelpWalk>>;
