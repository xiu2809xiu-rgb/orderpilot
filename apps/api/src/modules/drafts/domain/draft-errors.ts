import { DomainError } from "../../../common/domain-error.js";
import type { ContentRefusal } from "./draft-content-guard.js";

/** The kind or the subject has no draft yet: an SPR subject, or a kind written for another subject. */
export class DraftNotAvailableError extends DomainError {
  constructor(message: string) {
    super("DRAFT_NOT_AVAILABLE", message);
  }
}

/**
 * Sending is switched off here (production with no Mailpit address). A code of
 * its own, apart from UPSTREAM_UNAVAILABLE, so the web can tell "try again"
 * from "do not bother". No host, no port and no server text in the message.
 */
export class MailDisabledRefusedError extends DomainError {
  constructor() {
    super("MAIL_DISABLED", "Sending is switched off here. Your draft is kept.");
  }
}

/**
 * The text holds something a message may not carry. The message says which
 * kind of thing and never quotes the text, which stays out of every log and
 * audit row.
 */
export class DraftContentRefusedError extends DomainError {
  constructor(readonly reason: ContentRefusal) {
    super("DRAFT_CONTENT_REFUSED", DraftContentRefusedError.messageOf(reason));
  }

  private static messageOf(reason: ContentRefusal): string {
    switch (reason) {
      case "bank-detail":
        return "A message may not carry bank details. They travel only on the proforma invoice.";
      case "link":
        return "The drafted text holds a link, so it was not kept. Write the message yourself.";
      case "amount":
        return "The drafted text holds an amount, so it was not kept. Write the message yourself.";
    }
  }
}
