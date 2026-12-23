import {
  DUPLICATE_ORDER_PATH,
  type FieldIssue,
  type OrderFromDocumentRefusal,
} from "@orderpilot/shared";
import { DomainError } from "../../../common/domain-error.js";

/** The path of the refusal code in `details`, as the document review's refusals use it. */
export const SOURCE_REFUSAL_PATH = "document";

/**
 * Fixed words, one per code. None carries a PO number, a name or a value: the
 * order path is reached by a document a person may not own, so a sentence
 * must say nothing about what is in it.
 */
const WORDS: Record<OrderFromDocumentRefusal, string> = {
  not_confirmed: "This document is not confirmed. Confirm its fields first.",
  not_a_customer_po:
    "This document is not a customer PO, so no order can be made from it.",
  order_made: "An order has already been made from this document.",
  file_ordered: "An order has already been made from this PO file.",
  stale:
    "The document changed after you opened it. Open the order form again from the document.",
  po_number_differs:
    "The order's PO number must be the one confirmed on the document.",
  currency_not_usd:
    "The confirmed currency is not USD, and orders are held in USD in this build.",
  warnings_not_checked:
    "Check the lines against the PO and tick that you did before saving.",
};

/** Codes answered on a field of the form, 400 like any other value the form got wrong. */
const FIELD_PATH: Partial<Record<OrderFromDocumentRefusal, string>> = {
  po_number_differs: "externalDocumentNo",
  warnings_not_checked: "sourceDocument.warningsChecked",
};

/**
 * A refusal by the order-from-document path. The code is in `details` (path
 * `document`), so a screen reads it and never the words. `order_made` and
 * `file_ordered` also name the existing order on `existingOrderNo`, as the
 * duplicate rule does.
 */
export class SourceRefusedError extends DomainError {
  constructor(
    readonly reason: OrderFromDocumentRefusal,
    existingOrderNo: string | null = null,
  ) {
    const field = FIELD_PATH[reason];
    const details: FieldIssue[] = [];
    if (field !== undefined)
      details.push({ path: field, message: WORDS[reason] });
    details.push({ path: SOURCE_REFUSAL_PATH, message: reason });
    if (existingOrderNo !== null)
      details.push({ path: DUPLICATE_ORDER_PATH, message: existingOrderNo });
    super(
      field === undefined ? "CONFLICT" : "VALIDATION_FAILED",
      WORDS[reason],
      details,
    );
  }
}
