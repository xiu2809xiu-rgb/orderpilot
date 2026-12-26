import {
  ATTACHMENT_REFUSAL_PATH,
  type OrderAttachRefusal,
} from "@orderpilot/shared";
import { DomainError } from "../../../common/domain-error.js";

/**
 * Fixed words, one per code. None names a file, an order other than the
 * caller's own, or a person: the document may be anyone's, so a sentence must
 * say nothing about what exists.
 */
const WORDS: Record<OrderAttachRefusal, string> = {
  document_not_found: "This document was not found, or it is not one of yours.",
  already_attached: "This document is already attached to an order.",
  is_source:
    "An order was made from this document, so it cannot be attached as a file.",
  order_closed: "This order is void, so no file can be attached to it.",
  too_many: "This order already holds the most files it can.",
};

/**
 * A refusal by the attach path. The code is in `details` (path `attachment`),
 * so a screen reads it and never the words. A missing document is a 404, the
 * rest are 409.
 */
export class AttachRefusedError extends DomainError {
  constructor(readonly reason: OrderAttachRefusal) {
    super(
      reason === "document_not_found" ? "NOT_FOUND" : "CONFLICT",
      WORDS[reason],
      [{ path: ATTACHMENT_REFUSAL_PATH, message: reason }],
    );
  }
}
