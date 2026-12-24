import { createHash } from "node:crypto";

/**
 * The SHA-256 of a message, over an encoding that cannot be confused: moving a
 * character from the subject to the start of the body gives another digest,
 * which a delimiter between the fields would not (ADR 0104). The audit trail
 * holds this and never the text.
 */
export function draftDigest(
  recipient: string,
  subject: string,
  body: string,
): string {
  return createHash("sha256")
    .update(JSON.stringify([recipient, subject, body]))
    .digest("hex");
}
