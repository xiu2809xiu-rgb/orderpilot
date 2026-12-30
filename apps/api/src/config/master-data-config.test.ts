import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { inspect } from "node:util";
import { Writable } from "node:stream";
import { pino } from "pino";
import { describe, expect, it } from "vitest";
import { baseEnv } from "../../test/support/base-env.js";
import { AppConfig } from "./app-config.js";
import { ConfigError } from "./config-error.js";

const SECRET = "made-up-bc-secret-for-tests-0001";
const MOCK_API = "http://mock-business-central:8090/api/v2.0";
const MOCK_TOKEN = "http://mock-business-central:8090/oauth2/v2.0/token";
const REAL_API =
  "https://api.businesscentral.dynamics.com/v2.0/{tenant}/{environment}/api/v2.0";
const REAL_TOKEN =
  "https://login.microsoftonline.com/{tenant}/oauth2/v2.0/token";

/** A complete Business Central environment against the compose mock. */
function bcEnv(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return baseEnv({
    MASTER_DATA_SOURCE: "business-central",
    BC_API_URL: MOCK_API,
    BC_TOKEN_URL: MOCK_TOKEN,
    BC_COMPANY: "SPECTRA-MOCK",
    BC_CLIENT_ID: "orderpilot-mock-client",
    BC_CLIENT_SECRET: SECRET,
    BC_IS_MOCK: "true",
    ...overrides,
  });
}

function realEnv(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return bcEnv({
    BC_API_URL: REAL_API,
    BC_TOKEN_URL: REAL_TOKEN,
    BC_TENANT_ID: "contoso.example.test",
    BC_ENVIRONMENT: "Sandbox",
    BC_IS_MOCK: "",
    ...overrides,
  });
}

function without(env: NodeJS.ProcessEnv, name: string): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(env).filter(([key]) => key !== name),
  );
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

const production = (extra: NodeJS.ProcessEnv): NodeJS.ProcessEnv => ({
  APP_ENV: "production",
  DATA_ORIGIN: "synthetic",
  COOKIE_SECURE: "true",
  JWT_SECRET: "x".repeat(48),
  CORS_ORIGINS: "https://orderpilot.example.test",
  ...extra,
});

describe("MASTER_DATA_SOURCE", () => {
  it("is synthetic by default, with no Business Central settings and the AI settings as before", () => {
    const config = AppConfig.fromEnv(baseEnv());
    expect(config.masterData).toEqual({
      source: "synthetic",
      businessCentral: null,
    });
    expect(config.ai.provider).toBe("mock");
    expect(config.ai.timeoutMs).toBe(60_000);
  });

  it("reads an empty value as unset", () => {
    expect(
      AppConfig.fromEnv(baseEnv({ MASTER_DATA_SOURCE: "" })).masterData.source,
    ).toBe("synthetic");
  });

  it("builds the settings for business-central, with their defaults", () => {
    const { masterData } = AppConfig.fromEnv(bcEnv());
    expect(masterData.source).toBe("business-central");
    const settings = masterData.businessCentral;
    expect(settings).toMatchObject({
      apiUrl: MOCK_API,
      tokenUrl: MOCK_TOKEN,
      scope: "https://api.businesscentral.dynamics.com/.default",
      company: "SPECTRA-MOCK",
      clientId: "orderpilot-mock-client",
      timeoutMs: 10_000,
      maxAttempts: 3,
      operationDeadlineMs: 20_000,
      maxRows: 50_000,
      cacheSeconds: 30,
      mock: true,
    });
    expect(settings?.clientSecret.reveal()).toBe(SECRET);
  });

  it("fills the tenant and environment into both addresses, encoded", () => {
    const settings = AppConfig.fromEnv(realEnv()).masterData.businessCentral;
    expect(settings?.apiUrl).toBe(
      "https://api.businesscentral.dynamics.com/v2.0/contoso.example.test/Sandbox/api/v2.0",
    );
    expect(settings?.tokenUrl).toBe(
      "https://login.microsoftonline.com/contoso.example.test/oauth2/v2.0/token",
    );
    expect(settings?.mock).toBe(false);
  });

  it("refuses hybrid and any other value", () => {
    for (const value of ["hybrid", "bc", "Business-Central"]) {
      expect(messageFor(baseEnv({ MASTER_DATA_SOURCE: value }))).toContain(
        "MASTER_DATA_SOURCE",
      );
    }
  });

  it("names each missing variable and the file to create", () => {
    for (const name of [
      "BC_API_URL",
      "BC_TOKEN_URL",
      "BC_COMPANY",
      "BC_CLIENT_ID",
      "BC_CLIENT_SECRET",
    ]) {
      const message = messageFor(without(bcEnv(), name));
      expect(message, name).toContain(`${name}: is missing`);
      expect(message).toContain("root .env");
    }
  });

  it("needs no Business Central variable when the source is synthetic", () => {
    expect(() =>
      AppConfig.fromEnv(baseEnv({ BC_COMPANY: "", BC_CLIENT_ID: "" })),
    ).not.toThrow();
  });

  it("refuses a URL with a user name or password, naming the variable and not the value", () => {
    const message = messageFor(
      bcEnv({
        BC_API_URL: ["http://user", "hunter2-pw@127.0.0.1/api/v2.0"].join(":"),
      }),
    );
    expect(message).toContain("BC_API_URL");
    expect(message).not.toContain("hunter2-pw");
  });

  it("refuses a placeholder with no value", () => {
    expect(messageFor(without(realEnv(), "BC_TENANT_ID"))).toContain(
      "BC_TENANT_ID",
    );
    expect(messageFor(without(realEnv(), "BC_ENVIRONMENT"))).toContain(
      "BC_ENVIRONMENT",
    );
  });

  it("refuses a tenant or environment that could change the path", () => {
    for (const tenant of [
      "a/b",
      "a?b",
      "a#b",
      "a%2Fb",
      "my tenant.example.com",
    ]) {
      expect(messageFor(realEnv({ BC_TENANT_ID: tenant })), tenant).toContain(
        "BC_TENANT_ID",
      );
    }
    for (const environment of ["a/b", "a.b", "a b", "a@b", "a\\b"]) {
      expect(
        messageFor(realEnv({ BC_ENVIRONMENT: environment })),
        environment,
      ).toContain("BC_ENVIRONMENT");
    }
  });

  it("allows http only on this machine or for the compose mock", () => {
    const local = bcEnv({
      BC_API_URL: "http://127.0.0.1:8090/api/v2.0",
      BC_TOKEN_URL: "http://localhost:8090/oauth2/v2.0/token",
      BC_IS_MOCK: "",
    });
    expect(() => AppConfig.fromEnv(local)).not.toThrow();
    expect(() => AppConfig.fromEnv(bcEnv())).not.toThrow();
    const message = messageFor(bcEnv({ BC_IS_MOCK: "" }));
    expect(message).toContain("BC_API_URL");
    expect(message).toContain("BC_TOKEN_URL");
    expect(message).toContain("BC_IS_MOCK");
  });

  it("reads an empty BC_IS_MOCK as unset and an empty BC_MAX_ATTEMPTS as the default", () => {
    const settings = AppConfig.fromEnv(
      realEnv({ BC_IS_MOCK: "", BC_MAX_ATTEMPTS: "" }),
    ).masterData.businessCentral;
    expect(settings?.mock).toBe(false);
    expect(settings?.maxAttempts).toBe(3);
    expect(messageFor(realEnv({ BC_IS_MOCK: "yes" }))).toContain("BC_IS_MOCK");
  });

  it("keeps each number inside its range", () => {
    expect(messageFor(bcEnv({ BC_TIMEOUT_MS: "100" }))).toContain(
      "BC_TIMEOUT_MS",
    );
    expect(messageFor(bcEnv({ BC_MAX_ATTEMPTS: "9" }))).toContain(
      "BC_MAX_ATTEMPTS",
    );
    expect(messageFor(bcEnv({ BC_OPERATION_DEADLINE_MS: "5" }))).toContain(
      "BC_OPERATION_DEADLINE_MS",
    );
    expect(messageFor(bcEnv({ BC_MAX_ROWS: "10" }))).toContain("BC_MAX_ROWS");
  });

  it("BC_CACHE_SECONDS defaults to 30 and empty is the default", () => {
    const seconds = (value?: string): number | undefined =>
      AppConfig.fromEnv(
        bcEnv(value === undefined ? {} : { BC_CACHE_SECONDS: value }),
      ).masterData.businessCentral?.cacheSeconds;
    expect(seconds()).toBe(30);
    expect(seconds("")).toBe(30);
    expect(seconds("0")).toBe(0);
    expect(seconds("300")).toBe(300);
  });

  it("refuses a cache time outside 0 to 300 or that is not a number, naming the variable", () => {
    for (const value of ["301", "-1", "abc"]) {
      expect(messageFor(bcEnv({ BC_CACHE_SECONDS: value })), value).toContain(
        "BC_CACHE_SECONDS",
      );
    }
  });

  it("documents BC_CACHE_SECONDS in .env.example and passes it through compose", () => {
    const root = resolve(import.meta.dirname, "../../../..");
    const example = readFileSync(resolve(root, ".env.example"), "utf8");
    const compose = readFileSync(resolve(root, "docker-compose.yml"), "utf8");
    expect(example).toContain("# BC_CACHE_SECONDS=30");
    expect(compose).toContain("  BC_CACHE_SECONDS:\n");
  });
});

describe("CONNECTOR_WRITE_APPROVAL_MINUTES", () => {
  const minutes = (value?: string): number =>
    AppConfig.fromEnv(
      baseEnv(
        value === undefined ? {} : { CONNECTOR_WRITE_APPROVAL_MINUTES: value },
      ),
    ).connectors.writeApprovalMinutes;

  it("defaults to 60 and empty is the default", () => {
    expect(minutes()).toBe(60);
    expect(minutes("")).toBe(60);
    expect(minutes("5")).toBe(5);
    expect(minutes("1440")).toBe(1440);
  });

  it("refuses a time outside 5 to 1440 or that is not a number, naming the variable", () => {
    for (const value of ["4", "1441", "-1", "abc"]) {
      expect(
        messageFor(baseEnv({ CONNECTOR_WRITE_APPROVAL_MINUTES: value })),
        value,
      ).toContain("CONNECTOR_WRITE_APPROVAL_MINUTES");
    }
  });

  it("is documented in .env.example and passed through compose", () => {
    const root = resolve(import.meta.dirname, "../../../..");
    const example = readFileSync(resolve(root, ".env.example"), "utf8");
    const compose = readFileSync(resolve(root, "docker-compose.yml"), "utf8");
    expect(example).toContain("# CONNECTOR_WRITE_APPROVAL_MINUTES=60");
    expect(compose).toContain("  CONNECTOR_WRITE_APPROVAL_MINUTES:\n");
  });
});

describe("production and Business Central", () => {
  const reason = "synthetic beside real records";

  it("refuses business-central with the mock's URLs", () => {
    const message = messageFor(bcEnv(production({})));
    expect(message).toContain("MASTER_DATA_SOURCE");
    expect(message).toContain(reason);
  });

  it("refuses business-central with a real https address too", () => {
    const message = messageFor(realEnv(production({})));
    expect(message).toContain("MASTER_DATA_SOURCE");
    expect(message).toContain(reason);
  });

  it("still allows synthetic", () => {
    expect(() => AppConfig.fromEnv(baseEnv(production({})))).not.toThrow();
  });
});

describe("the secret", () => {
  const config = AppConfig.fromEnv(bcEnv());
  // Typed unknown on purpose: the lint rule would call a plain String() of an object a mistake.
  const masterData: unknown = config.masterData;

  it("is absent from every common way to print the config", () => {
    const shown = [
      JSON.stringify(config),
      String(masterData),
      inspect(config, { depth: 8 }),
      inspect(config.masterData, { depth: 8 }),
      JSON.stringify(config.masterData.businessCentral),
    ];
    for (const text of shown) expect(text).not.toContain(SECRET);
  });

  it("is absent from a logger line", () => {
    let written = "";
    const stream = new Writable({
      write(chunk: Buffer, _encoding, done) {
        written += chunk.toString("utf8");
        done();
      },
    });
    pino(stream).info({ config }, "started");
    pino(stream).info(config.masterData, "started");
    expect(written).toContain("[redacted]");
    expect(written).not.toContain(SECRET);
  });

  it("is not repeated in a config error", () => {
    expect(messageFor(bcEnv({ BC_SCOPE: "x".repeat(600) }))).not.toContain(
      SECRET,
    );
  });
});
