import { Module } from "@nestjs/common";
import { AppConfig } from "../../config/app-config.js";
import { Mailer } from "./mailer.js";
import { MailpitMailer } from "./mailpit-mailer.js";
import { RefusingMailer } from "./refusing-mailer.js";

/**
 * The port to the mail server and the one adapter that is bound (ADR 0104).
 * A stack that was never given a test inbox gets the adapter that refuses, so it
 * sends nothing (mail-settings.ts says which that is). `AppConfig` is global.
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
