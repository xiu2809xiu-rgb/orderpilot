import type { DocumentRefusal, ErrorCode } from "@orderpilot/shared";
import { DomainError } from "../../../common/domain-error.js";

/**
 * The envelope code each refusal travels under. `too_large` is the one that
 * is not thrown from here: a body over the limit is a 413, which the
 * controller answers itself, and the code is kept for the audit row.
 */
const ENVELOPE_CODE: Record<DocumentRefusal, ErrorCode> = {
  wrong_type: "VALIDATION_FAILED",
  too_large: "VALIDATION_FAILED",
  empty: "VALIDATION_FAILED",
  not_pdf: "VALIDATION_FAILED",
  cut_off: "VALIDATION_FAILED",
  interrupted: "VALIDATION_FAILED",
  active_content: "VALIDATION_FAILED",
  encrypted: "VALIDATION_FAILED",
  rate_limited: "RATE_LIMITED",
};

/** Plain English for logs and `.http` users. The web words each code itself. */
const MESSAGE: Record<DocumentRefusal, string> = {
  wrong_type: "Send the document as a PDF (Content-Type application/pdf).",
  too_large: "The document is larger than 10 MiB.",
  empty: "No document was sent, or it is too small to be a PDF.",
  not_pdf: "This file is not a PDF.",
  cut_off: "This PDF is cut off: it has no end marker.",
  interrupted: "The upload was cut off before the whole file arrived.",
  active_content: "This PDF holds a script, a launch action or an attachment.",
  encrypted: "This PDF is encrypted or protected with a password.",
  rate_limited: "Too many documents were sent. Try again later.",
};

/**
 * An upload was refused. `details[0].message` is the machine code from
 * `DOCUMENT_REFUSALS`: the web turns it into its own words, so the envelope's
 * `message` can stay English for the people who read logs.
 */
export class DocumentRefusalError extends DomainError {
  constructor(
    readonly refusal: DocumentRefusal,
    /** Seconds to wait, for rate_limited: the controller sends it as Retry-After. */
    readonly retryAfterSeconds: number | null = null,
    /** For rate_limited: the window that was full, for the audit row. */
    readonly window: "hour" | "day" | null = null,
  ) {
    super(ENVELOPE_CODE[refusal], MESSAGE[refusal], [
      { path: "document", message: refusal },
    ]);
  }
}
