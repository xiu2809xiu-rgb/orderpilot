import {
  ConflictError,
  DomainError,
  ValidationFailedError,
} from "../../../common/domain-error.js";
import type { ContentRefusal } from "./draft-content-guard.js";

/** The kind or the subject has no draft yet: an SPR subject, or a kind written for another subject. */
export class DraftNotAvailableError extends DomainError {
  constructor(message: string) {
    super("DRAFT_NOT_AVAILABLE", message);
  }
}

/**
 * One open request for a revised PO is enough for an order. Its detail tells
 * this 409 from the one for five open drafts.
 */
export class RequestOpenError extends ConflictError {
  constructor() {
    super(
      "A request for a revised PO is already open for this order. Send it, or discard it first.",
      [{ path: "kind", message: "request_open" }],
    );
  }
}

/** A note to the writer still stands in the text, in brackets. */
export class NoteToWriterError extends ValidationFailedError {
  constructor() {
    super([
      {
        path: "body",
        message:
          "The text still has a note in brackets for the person who writes it.",
      },
    ]);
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
