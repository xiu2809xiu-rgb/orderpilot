import { describe, expect, it } from "vitest";
import { baseEnv } from "../../test/support/base-env.js";
import { AppConfig } from "./app-config.js";
import { ConfigError } from "./config-error.js";
import { parseSender } from "./mail-settings.js";

/** A valid production environment, so the one rule under test is the only one that can fail. */
function productionEnv(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return baseEnv({
    APP_ENV: "production",
    COOKIE_SECURE: "true",
    JWT_SECRET: "x".repeat(48),
    CORS_ORIGINS: "https://orderpilot.example.test",
    DATA_ORIGIN: "synthetic",
    ...overrides,
  });
}

/** The same for the live demo, which runs with APP_ENV=demo. */
function demoEnv(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return productionEnv({ APP_ENV: "demo", ...overrides });
}

function messageFor(env: NodeJS.ProcessEnv): string {
  try {
    AppConfig.fromEnv(env, {
      createFile: "the root .env",
      readFiles: ["apps/api/.env", ".env"],
    });
  } catch (error) {
    expect(error).toBeInstanceOf(ConfigError);
    return (error as ConfigError).message;
  }
  throw new Error("expected a ConfigError");
}

describe("the mail settings", () => {
  it("default to Mailpit's port on this machine, the example sender and a 5 second deadline", () => {
    const { mail } = AppConfig.fromEnv(baseEnv());
    expect(mail).toEqual({
      enabled: true,
      disabledReason: null,
      host: "127.0.0.1",
      port: 1025,
      from: {
        name: "OrderPilot",
        address: "orderpilot@example.test",
        domain: "example.test",
      },
      timeoutMs: 5000,
    });
  });

  it("refuses a host that is not Mailpit, naming the variable and never the value, in every environment", () => {
    for (const env of [
      baseEnv({ SMTP_HOST: "smtp.gmail.com" }),
      baseEnv({ APP_ENV: "demo", SMTP_HOST: "smtp.gmail.com" }),
      productionEnv({ SMTP_HOST: "smtp.gmail.com" }),
    ]) {
      const message = messageFor(env);
      expect(message).toContain("SMTP_HOST");
      expect(message).not.toContain("gmail");
    }
  });

  it("accepts the four names, in any case", () => {
    for (const host of [
      "mailpit",
      "localhost",
      "127.0.0.1",
      "::1",
      "MAILPIT",
    ]) {
      const { mail } = AppConfig.fromEnv(baseEnv({ SMTP_HOST: host }));
      expect(mail.host).toBe(host.toLowerCase());
    }
  });

  it("refuses a sender on a real domain, with a line break, with two addresses or with a long name, never quoting it", () => {
    for (const from of [
      "OrderPilot <orderpilot@gmail.com>",
      "Order\r\nBcc: x@example.test <a@example.test>",
      "a@example.test, b@example.test",
      `${"N".repeat(65)} <a@example.test>`,
    ]) {
      const message = messageFor(baseEnv({ SMTP_FROM: from }));
      expect(message).toContain("SMTP_FROM");
      expect(message).not.toContain("gmail");
      expect(message).not.toContain("Bcc");
    }
  });

  it("refuses a port and a deadline out of range", () => {
    for (const [name, value] of [
      ["SMTP_PORT", "0"],
      ["SMTP_PORT", "65536"],
      ["SMTP_TIMEOUT_MS", "499"],
      ["SMTP_TIMEOUT_MS", "15001"],
    ] as const) {
      expect(messageFor(baseEnv({ [name]: value })), name).toContain(name);
    }
    expect(
      AppConfig.fromEnv(baseEnv({ SMTP_TIMEOUT_MS: "500" })).mail.timeoutMs,
    ).toBe(500);
    expect(AppConfig.fromEnv(baseEnv({ SMTP_PORT: "65535" })).mail.port).toBe(
      65535,
    );
  });

  it.each([
    ["the live demo", demoEnv],
    ["production", productionEnv],
  ])(
    "send nothing in %s unless a Mailpit address is set, and an empty value counts as not set",
    (_, env) => {
      for (const host of [undefined, ""]) {
        const { mail } = AppConfig.fromEnv(env({ SMTP_HOST: host }));
        expect(mail.enabled).toBe(false);
        expect(mail.disabledReason).toBe("not-configured");
      }
      const set = AppConfig.fromEnv(env({ SMTP_HOST: "mailpit" }));
      expect(set.mail.enabled).toBe(true);
      expect(set.mail.disabledReason).toBeNull();
      expect(set.mail.host).toBe("mailpit");
    },
  );

  it("send to this machine with APP_ENV=local and the host unset", () => {
    for (const host of [undefined, ""]) {
      const { mail } = AppConfig.fromEnv(baseEnv({ SMTP_HOST: host }));
      expect(mail.enabled).toBe(true);
      expect(mail.host).toBe("127.0.0.1");
    }
  });
});

describe("parseSender", () => {
  it("reads a bare address and a named one, lower-casing the address", () => {
    expect(parseSender("Ops@Example.Test")).toEqual({
      name: "",
      address: "ops@example.test",
      domain: "example.test",
    });
    expect(parseSender("  Order Pilot <ops@example.test> ")).toEqual({
      name: "Order Pilot",
      address: "ops@example.test",
      domain: "example.test",
    });
  });

  it("refuses a name with a quote, an angle bracket, a comma, a semicolon, a backslash or a control character", () => {
    for (const name of [
      'a"b',
      "a<b",
      "a,b",
      "a;b",
      "a\\b",
      "a\u0000b",
      "a\tb",
    ]) {
      expect(parseSender(`${name} <ops@example.test>`), name).toBeNull();
    }
  });

  it("refuses a second angle bracket, a missing closing one and an address on a real domain", () => {
    for (const text of [
      "A <ops@example.test> <b@example.test>",
      "A <ops@example.test",
      "A <ops@gmail.com>",
      "",
    ]) {
      expect(parseSender(text), text).toBeNull();
    }
  });
});
