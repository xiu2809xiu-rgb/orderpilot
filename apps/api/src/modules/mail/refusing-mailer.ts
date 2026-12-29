import { MailDisabledError } from "./mail-failure.js";
import { Mailer } from "./mailer.js";

/** Stands in where nothing may be sent: it opens no socket and says so. */
export class RefusingMailer extends Mailer {
  readonly sendingEnabled = false;

  send(): Promise<{ messageId: string }> {
    return Promise.reject(new MailDisabledError());
  }
}
