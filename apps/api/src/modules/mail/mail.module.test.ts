import "reflect-metadata";
import { Test } from "@nestjs/testing";
import { describe, expect, it } from "vitest";
import { baseEnv } from "../../../test/support/base-env.js";
import { AppConfig } from "../../config/app-config.js";
import { ConfigModule } from "../../config/config.module.js";
import { Mailer } from "./mailer.js";
import { MailModule } from "./mail.module.js";
import { MailpitMailer } from "./mailpit-mailer.js";
import { RefusingMailer } from "./refusing-mailer.js";

async function mailerFor(env: NodeJS.ProcessEnv): Promise<Mailer> {
  const ref = await Test.createTestingModule({
    imports: [
      ConfigModule.forRoot(AppConfig.fromEnv(env), "script"),
      MailModule,
    ],
  }).compile();
  return ref.get(Mailer);
}

const production = (extra: NodeJS.ProcessEnv): NodeJS.ProcessEnv =>
  baseEnv({
    APP_ENV: "production",
    COOKIE_SECURE: "true",
    JWT_SECRET: "x".repeat(48),
    CORS_ORIGINS: "https://orderpilot.example.test",
    DATA_ORIGIN: "synthetic",
    ...extra,
  });

describe("MailModule", () => {
  it.each(["demo", "production"])(
    "binds the refusing adapter in %s with no Mailpit address, and the Mailpit adapter with one",
    async (appEnv) => {
      for (const extra of [{}, { SMTP_HOST: "" }]) {
        expect(
          await mailerFor(production({ APP_ENV: appEnv, ...extra })),
        ).toBeInstanceOf(RefusingMailer);
      }
      expect(
        await mailerFor(production({ APP_ENV: appEnv, SMTP_HOST: "mailpit" })),
      ).toBeInstanceOf(MailpitMailer);
    },
  );

  it("binds the Mailpit adapter in local, with the host unset", async () => {
    expect(await mailerFor(baseEnv())).toBeInstanceOf(MailpitMailer);
  });

  it("says sending works with the Mailpit adapter and not with the refusing one", async () => {
    expect((await mailerFor(baseEnv())).sendingEnabled).toBe(true);
    expect((await mailerFor(production({}))).sendingEnabled).toBe(false);
  });
});
