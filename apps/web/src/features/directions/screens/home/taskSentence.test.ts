import type { WorkflowTask } from "@orderpilot/shared";
import type { TFunction } from "i18next";
import { beforeAll, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { makeTask } from "./homeTestKit";
import { taskSentence } from "./taskSentence";

let t: TFunction<"directions-home">;
beforeAll(async () => {
  await i18n.loadNamespaces("directions-home");
  t = i18n.getFixedT("en", "directions-home");
});

const CUSTOMER = "Synthetic Harbour Traders";
/** Every kind there is: a new one does not compile until it has its sentence here. */
const SENTENCES: Record<
  WorkflowTask["kind"],
  { named: string; unnamed: string }
> = {
  REVIEW_FIELDS: {
    named: "Confirm the PO from Synthetic Harbour Traders",
    unnamed: "Confirm the fields read from the PO",
  },
  CHECK_STOCK: {
    named: "Check the stock for Synthetic Harbour Traders",
    unnamed: "Check the stock",
  },
  REQUEST_PO_REVISION: {
    named: "Ask Synthetic Harbour Traders for a revised PO",
    unnamed: "Ask the customer for a revised PO",
  },
  RAISE_SPR: {
    named: "Raise the SPR for SO-0101",
    unnamed: "Raise the SPR for SO-0101",
  },
  ROUTE_SPR: {
    named: "Send the SPR to the approvers",
    unnamed: "Send the SPR to the approvers",
  },
  APPROVE_SPR: {
    named: "Approve SPR-20261115-0007",
    unnamed: "Approve SPR-20261115-0007",
  },
  HAND_BACK_SPR: {
    named: "Hand the SPR back to the product manager",
    unnamed: "Hand the SPR back to the product manager",
  },
  PLACE_VENDOR_PO: {
    named: "Place the vendor PO",
    unnamed: "Place the vendor PO",
  },
  SEND_PI: {
    named: "Send the PI to Synthetic Harbour Traders",
    unnamed: "Send the PI to the customer",
  },
  CONFIRM_PAYMENT: {
    named: "Confirm the payment from Synthetic Harbour Traders",
    unnamed: "Confirm the payment",
  },
  PACK_ORDER: {
    named: "Pack the order for Synthetic Harbour Traders",
    unnamed: "Pack the order",
  },
  RECOUNT_CARTONS: {
    named: "Recount the cartons for Synthetic Harbour Traders",
    unnamed: "Recount the cartons",
  },
  ADD_SHIPPING_DOCUMENTS: {
    named: "Add the shipping documents for Synthetic Harbour Traders",
    unnamed: "Add the shipping documents",
  },
};

describe("a task as one sentence", () => {
  it.each(Object.entries(SENTENCES))(
    "says what to do and for whom (%s)",
    (kind, { named, unnamed }) => {
      const task = makeTask({
        kind: kind as WorkflowTask["kind"],
        orderNo: "SO-0101",
        ref: { recordNo: "SPR-20261115-0007", navisionNo: null },
        customerName: CUSTOMER,
      });
      expect(taskSentence(t, task)).toBe(named);
      expect(taskSentence(t, { ...task, customerName: undefined })).toBe(
        unnamed,
      );
    },
  );

  it("is still a sentence for an SPR with neither a number nor an order", () => {
    const bare = { orderNo: null, ref: null, customerName: CUSTOMER };
    expect(taskSentence(t, makeTask({ kind: "APPROVE_SPR", ...bare }))).toBe(
      "Approve the SPR",
    );
    expect(taskSentence(t, makeTask({ kind: "RAISE_SPR", ...bare }))).toBe(
      "Raise an SPR",
    );
  });
});
