import type { OutboundMail } from "./domain/outbound-mail.js";

/**
 * The port to whatever takes a message out of the system (ADR 0104). It is
 * the Nest token too, as `AiDestinationPolicy` is. It accepts only an
 * `OutboundMail`, which cannot be made from a raw string. There are two
 * adapters: one to Mailpit and one that always refuses.
 */
export abstract class Mailer {
  /** Resolves once the server has taken the message, with the Message-ID it was sent under. */
  abstract send(mail: OutboundMail): Promise<{ messageId: string }>;
}
