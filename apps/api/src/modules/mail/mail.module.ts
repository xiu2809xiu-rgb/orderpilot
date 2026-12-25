import { Module } from "@nestjs/common";
import { AppConfig } from "../../config/app-config.js";
import { Mailer } from "./mailer.js";
import { MailpitMailer } from "./mailpit-mailer.js";
import { RefusingMailer } from "./refusing-mailer.js";

/**
 * The port to the mail server and the one adapter that is bound (ADR 0104).
 * Production with no Mailpit address set gets the adapter that refuses, so a
 * stack that was never given a test inbox sends nothing. `AppConfig` is global.
 */
@Module({
  providers: [
    {
      provide: Mailer,
      useFactory: (config: AppConfig): Mailer =>
        config.mail.enabled
          ? new MailpitMailer(config.mail)
          : new RefusingMailer(),
      inject: [AppConfig],
    },
  ],
  exports: [Mailer],
})
export class MailModule {}
