import type { OutboundMail } from "./domain/outbound-mail.js";

/**
 * The port to whatever takes a message out of the system (ADR 0104). It is
 * the Nest token too, as `AiDestinationPolicy` is. It accepts only an
 * `OutboundMail`, which cannot be made from a raw string. There are two
 * adapters: one to Mailpit and one that always refuses.
 */
export abstract class Mailer {
  /**
   * False where nothing may ever be sent, so a screen can leave the send button
   * out. It says nothing about whether the server is reachable right now.
   */
  abstract readonly sendingEnabled: boolean;

  /** Resolves once the server has taken the message, with the Message-ID it was sent under. */
  abstract send(mail: OutboundMail): Promise<{ messageId: string }>;
}
