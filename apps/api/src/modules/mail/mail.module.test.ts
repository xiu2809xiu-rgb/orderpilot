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
  it("binds the refusing adapter in production with no Mailpit address", async () => {
    expect(await mailerFor(production({}))).toBeInstanceOf(RefusingMailer);
    expect(await mailerFor(production({ SMTP_HOST: "" }))).toBeInstanceOf(
      RefusingMailer,
    );
  });

  it("binds the Mailpit adapter in production when the address is set", async () => {
    expect(
      await mailerFor(production({ SMTP_HOST: "mailpit" })),
    ).toBeInstanceOf(MailpitMailer);
  });

  it("binds the Mailpit adapter in local, with the host unset", async () => {
    expect(await mailerFor(baseEnv())).toBeInstanceOf(MailpitMailer);
  });

  it("says sending works with the Mailpit adapter and not with the refusing one", async () => {
    expect((await mailerFor(baseEnv())).sendingEnabled).toBe(true);
    expect((await mailerFor(production({}))).sendingEnabled).toBe(false);
  });
});
