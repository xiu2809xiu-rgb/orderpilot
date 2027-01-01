import { expect } from "../fixtures.js";
import type { HelpWalk, HelpWalker } from "../help-walker.js";
import { reviseNewOrder, submitNewOrder } from "../orders.js";
import { heldOrder, newDraft } from "./made.js";

const theDraft = (w: HelpWalker) => w.made("a draft", newDraft);

export const ORDER_WALKS = {
  "enter-order": {
    as: "PRODUCT_MANAGER",
    async go(w) {
      await w.menu("Orders");
      await w.press("New order");
      await w.see(
        // The form alone has this one: the list has customers too.
        "Customer PO number",
        "Customer",
        "Order date",
        "Shipment date",
        "Prepayment",
        "Item",
        "Quantity",
        "Unit price",
        "Save",
      );
    },
  },
  "submit-order": {
    as: "PRODUCT_MANAGER",
    async go(w) {
      await w.order(await theDraft(w));
      await w.see("Save");
      await w.press("Submit order");
      await w.seeIn({ inside: w.dialog }, "Submit order");
    },
  },
  "change-order": {
    as: "PRODUCT_MANAGER",
    async go(w) {
      await w.order(await theDraft(w));
      await w.see("Save");
    },
  },
  "void-order": {
    as: "PRODUCT_MANAGER",
    async go(w) {
      await w.order(await theDraft(w));
      await w.press("Void");
      await w.see("Reason", "Hold to void order");
    },
  },
  "cancel-order": {
    as: "SUPPORT",
    async go(w) {
      await w.order(await heldOrder(w));
      await w.press("See its steps");
      await w.press("Cancel order");
      await w.see("Why is it cancelled?", "Hold to cancel the order");
    },
  },
  "revise-po": {
    as: "PRODUCT_MANAGER",
    async go(w) {
      await w.order(await submitNewOrder());
      await w.tab("Versions");
      await w.press("Enter a revised PO");
      await w.page.getByRole("textbox", { name: "Quantity, line 1" }).fill("3");
      await w.press("See what changes");
      await w.seeIn({ begins: true }, "Confirm PO version");
    },
  },
  "message-customer": {
    as: "SUPPORT",
    async go(w) {
      await w.order(await heldOrder(w));
      await w.tab("Messages");
      await w.press("New message");
      await w.see("Write it myself");
      await w.press("Draft with AI");
      await w.press("Edit");
      await w.see("Save");
      await w.press("Cancel");
      await w.see("Send");
    },
  },
  "customer-access": {
    as: "SUPPORT",
    async go(w) {
      await w.order("SO-0006");
      await w.see("Messages");
    },
  },
  "po-versions": {
    as: "APPROVER",
    async go(w) {
      await w.order(await reviseNewOrder());
      await w.tab("Versions");
      await w.press("View lines");
      await expect(w.named("Hide lines")).toBeVisible();
      await w.see("Earlier PO version", "Later PO version");
    },
  },
} satisfies Partial<Record<string, HelpWalk>>;
