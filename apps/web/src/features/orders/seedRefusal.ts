import {
  DUPLICATE_ORDER_PATH,
  ORDER_FROM_DOCUMENT_REFUSALS,
  existingOrderOf,
  type OrderFromDocumentRefusal,
} from "@orderpilot/shared";
import { ApiError } from "@/lib/api/errors";

/** What the server refused, in the words of the form: a refusal code, or a document that is gone. */
export type SeedRefusalCode = OrderFromDocumentRefusal | "document_gone";

export interface SeedRefusal {
  code: SeedRefusalCode;
  /** The order the refusal names, for order_made and file_ordered. */
  orderNo: string | null;
}

function isRefusalCode(word: string): word is OrderFromDocumentRefusal {
  return (ORDER_FROM_DOCUMENT_REFUSALS as readonly string[]).includes(word);
}

/**
 * Which refusal of the order-from-a-document path an error is, or null for any
 * other error. The code is read from the `document` detail, or from the second
 * detail of `po_number_differs` and `warnings_not_checked`, whose first detail
 * names the field. An old duplicate PO number has no such detail and stays the
 * business of the duplicate notice.
 */
export function seedRefusalOf(error: unknown): SeedRefusal | null {
  if (!(error instanceof ApiError)) return null;
  for (const issue of error.details) {
    if (isRefusalCode(issue.message) && issue.path !== DUPLICATE_ORDER_PATH) {
      return { code: issue.message, orderNo: existingOrderOf(error.details) };
    }
  }
  // The document vanished or left the person's scope while the save ran.
  if (error.status === 404) return { code: "document_gone", orderNo: null };
  return null;
}

/** Every code the form has words for, so a test can check the locale file holds each. */
export const SEED_REFUSAL_CODES: readonly SeedRefusalCode[] = [
  ...ORDER_FROM_DOCUMENT_REFUSALS,
  "document_gone",
];
