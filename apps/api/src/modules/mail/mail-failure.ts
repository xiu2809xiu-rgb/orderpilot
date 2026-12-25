/** Why a send did not leave. Four words: the server's own text, a host and a port never reach a log, an audit row or a person. */
export type MailFailureReason = "connect" | "timeout" | "rejected" | "disabled";

/** The mail server was not reached, did not answer in time, or refused the message. Retry can help. */
export class MailUnavailableError extends Error {
  constructor(readonly reason: Exclude<MailFailureReason, "disabled">) {
    super(`The mail server did not take the message (${reason}).`);
    this.name = "MailUnavailableError";
  }
}

/** The sender is switched off here, so a retry is no use. */
export class MailDisabledError extends Error {
  readonly reason = "disabled" as const;

  constructor() {
    super("Sending is switched off here.");
    this.name = "MailDisabledError";
  }
}

const CONNECT_CODES = [
  "ECONNECTION",
  "ESOCKET",
  "ECONNREFUSED",
  "ECONNRESET",
  "ENOTFOUND",
  "EDNS",
];
const REJECTED_CODES = ["EENVELOPE", "EMESSAGE", "EPROTOCOL", "EAUTH", "ETLS"];

interface ErrorShape {
  readonly code?: unknown;
  readonly responseCode?: unknown;
}

function shapeOf(error: unknown): ErrorShape {
  return typeof error === "object" && error !== null ? error : {};
}

/**
 * Maps what the mail library threw to one of three reasons, from its error
 * `code` and the server's reply code only, never from a message. Anything not
 * recognised is "connect": it is retryable, and no new fact is invented.
 */
export function failureOf(
  error: unknown,
): Exclude<MailFailureReason, "disabled"> {
  const { code, responseCode } = shapeOf(error);
  if (typeof code === "string") {
    if (code === "ETIMEDOUT") return "timeout";
    if (REJECTED_CODES.includes(code)) return "rejected";
    if (CONNECT_CODES.includes(code)) return "connect";
  }
  if (
    typeof responseCode === "number" &&
    responseCode >= 400 &&
    responseCode <= 599
  ) {
    return "rejected";
  }
  return "connect";
}
