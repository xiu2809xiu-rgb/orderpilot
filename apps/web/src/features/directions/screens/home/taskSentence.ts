import type { WorkflowTask } from "@orderpilot/shared";
import type { TFunction } from "i18next";

/** The kinds whose sentence names the customer, when the task knows one. */
const FOR_CUSTOMER: ReadonlySet<WorkflowTask["kind"]> = new Set([
  "REVIEW_FIELDS",
  "CHECK_STOCK",
  "REQUEST_PO_REVISION",
  "SEND_PI",
  "CONFIRM_PAYMENT",
  "PACK_ORDER",
  "RECOUNT_CARTONS",
  "ADD_SHIPPING_DOCUMENTS",
]);

/**
 * A task as one plain sentence that says what to do and for whom: "Send the PI
 * to Synthetic Harbour Traders". An SPR is not for a customer, so its sentence
 * names the order it is raised for, or its own number once it has one.
 */
export function taskSentence(
  t: TFunction<"directions-home">,
  { kind, orderNo, customerName, ref }: WorkflowTask,
): string {
  if (kind === "APPROVE_SPR" && ref) {
    return t("needs.sprTask.APPROVE_SPR", { recordNo: ref.recordNo });
  }
  if (kind === "RAISE_SPR" && orderNo) {
    return t("needs.raiseSpr", { orderNo });
  }
  if (customerName && FOR_CUSTOMER.has(kind)) {
    return t(`needs.for.${kind}`, { customer: customerName });
  }
  return t(`needs.kind.${kind}`);
}
