import { createTransport } from "nodemailer";
import type { MailSettings } from "../../config/mail-settings.js";
import type { OutboundMail } from "./domain/outbound-mail.js";
import { failureOf, MailUnavailableError } from "./mail-failure.js";
import { Mailer } from "./mailer.js";

/** What the adapter hands the library. Nothing else is ever set: no html, attachments, cc, bcc, reply-to or header. */
export interface MailpitMessage {
  readonly envelope: { readonly from: string; readonly to: readonly string[] };
  readonly from: { readonly name: string; readonly address: string };
  readonly to: string;
  readonly subject: string;
  readonly text: string;
  readonly messageId: string;
}

/** The part of the library's transport the adapter uses, so a test can stand a fake in its place. */
export interface MailTransport {
  sendMail(message: MailpitMessage): Promise<{
    readonly accepted: readonly string[];
    readonly rejected: readonly string[];
    readonly messageId: string;
  }>;
  close(): void;
}

export type MailTransportFactory = (settings: MailSettings) => MailTransport;

/** The name given to the server in EHLO, fixed so this machine's own name is never sent. */
const EHLO_NAME = "orderpilot.example.test";

/**
 * Fixed in code, not configuration (ADR 0104): Mailpit has no login and no
 * TLS, and nothing here lets a setting add either. A message goes over one
 * plain connection to the host and port of the settings, which the
 * configuration already limited to Mailpit's names.
 */
function libraryTransport(settings: MailSettings): MailTransport {
  const transport = createTransport({
    host: settings.host,
    port: settings.port,
    secure: false,
    ignoreTLS: true,
    requireTLS: false,
    pool: false,
    connectionTimeout: settings.timeoutMs,
    greetingTimeout: settings.timeoutMs,
    socketTimeout: settings.timeoutMs,
    disableFileAccess: true,
    disableUrlAccess: true,
    name: EHLO_NAME,
    logger: false,
    debug: false,
  });
  return {
    sendMail: (message) =>
      transport.sendMail({
        envelope: { from: message.envelope.from, to: [...message.envelope.to] },
        from: message.from,
        to: message.to,
        subject: message.subject,
        text: message.text,
        messageId: message.messageId,
      }),
    close: () => {
      transport.close();
    },
  };
}

/**
 * The adapter to Mailpit, the test inbox, and the only file that imports the
 * mail library (a lint rule and a test say so). One send has one hard
 * deadline: the library's own three timeouts and a race against the same
 * deadline, so a server that answers a byte a second cannot hold the caller
 * for longer. A message the server takes a moment after the deadline is the
 * one case that is sent and reported as failed; a retry then sends it again
 * under the same Message-ID (ADR 0104).
 */
export class MailpitMailer extends Mailer {
  readonly sendingEnabled = true;

  constructor(
    private readonly settings: MailSettings,
    private readonly makeTransport: MailTransportFactory = libraryTransport,
  ) {
    super();
  }

  async send(mail: OutboundMail): Promise<{ messageId: string }> {
    // A transport for each send: a send that lost the race is closed with
    // its own transport, and cannot touch the next one.
    const transport = this.makeTransport(this.settings);
    let timer: NodeJS.Timeout | undefined;
    const deadline = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        reject(new MailUnavailableError("timeout"));
      }, this.settings.timeoutMs);
    });
    const attempt = transport.sendMail({
      envelope: { from: this.settings.from.address, to: [mail.to] },
      from: {
        name: this.settings.from.name,
        address: this.settings.from.address,
      },
      to: mail.to,
      subject: mail.subject,
      text: mail.text,
      messageId: mail.messageId,
    });
    // After a lost race the library's promise may still reject: nobody waits
    // for it, and an unhandled rejection must not reach the process.
    attempt.catch(() => undefined);
    try {
      const info = await Promise.race([attempt, deadline]);
      const accepted =
        info.accepted.length === 1 && info.accepted[0] === mail.to;
      if (!accepted || info.rejected.length > 0) {
        throw new MailUnavailableError("rejected");
      }
      return { messageId: mail.messageId };
    } catch (error) {
      throw error instanceof MailUnavailableError
        ? error
        : new MailUnavailableError(failureOf(error));
    } finally {
      clearTimeout(timer);
      try {
        transport.close();
      } catch {
        // Closing a transport that already ended has nothing left to report.
      }
    }
  }
}
