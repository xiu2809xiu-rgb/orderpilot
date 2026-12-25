import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { baseEnv } from "../../../../test/support/base-env.js";
import { AppConfig } from "../../../config/app-config.js";
import { RECORD_KINDS } from "../domain/system-connector.js";
import { systemRuntime } from "../http/connector-runtime.js";
import {
  RealisticFront,
  type RecordedRequest,
} from "../testing/realistic-front.contract.js";
import {
  startMock,
  type StartedMock,
} from "../testing/start-mock-business-central.contract.js";
import { BusinessCentralConnector } from "./business-central-connector.js";

/*
 * "Configuration only" proved for what a mock can prove: URLs, credentials,
 * scope, the tenant path, a string expires_in and skiptoken links. The adapter
 * gets its settings from AppConfig and reads nothing else. This test hands the
 * process a recording `process.env` while the adapter runs and lists every
 * name that was asked for. A real tenant is NOT covered (T-2).
 */

const OTHER = "sentinel-1";
const AWS = "sentinel-2";

/**
 * What Node and its fetch read for themselves: proxy settings, TLS and debug
 * switches, the time zone. They are not ours, so they are allowed; anything
 * else, above all a BC_ name or a sentinel, fails the test.
 */
const NODE_OWN = new Set([
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "NO_PROXY",
  "ALL_PROXY",
  "http_proxy",
  "https_proxy",
  "no_proxy",
  "all_proxy",
  "NODE_DEBUG",
  "NODE_EXTRA_CA_CERTS",
  "NODE_TLS_REJECT_UNAUTHORIZED",
  "NODE_USE_ENV_PROXY",
  "NODE_OPTIONS",
  "TZ",
  // Found by running once with an empty list: undici (Node's fetch) checks the
  // first when it loads its WebAssembly parser, and the test runner's worker
  // answers the second when asked what it is.
  "UNDICI_NO_WASM_SIMD",
  "JEST_WORKER_ID",
]);

function envFor(front: RealisticFront, mock: StartedMock): NodeJS.ProcessEnv {
  return baseEnv({
    MASTER_DATA_SOURCE: "business-central",
    // The placeholders are filled from the tenant and the environment, as in a real setup.
    BC_API_URL: `${front.base}/v2.0/{tenant}/{environment}/api/v2.0`,
    BC_TOKEN_URL: `${front.base}/{tenant}/oauth2/v2.0/token`,
    BC_TENANT_ID: front.tenant,
    BC_ENVIRONMENT: front.environment,
    BC_COMPANY: "SPECTRA-MOCK",
    BC_CLIENT_ID: mock.clientId,
    BC_CLIENT_SECRET: mock.clientSecret,
    BC_IS_MOCK: "true",
    SOME_OTHER_SECRET: OTHER,
    AWS_SECRET_ACCESS_KEY: AWS,
  });
}

function connectorFrom(config: AppConfig): BusinessCentralConnector {
  const settings = config.masterData.businessCentral;
  if (settings === null) throw new Error("expected Business Central settings");
  return new BusinessCentralConnector(settings, {
    runtime: systemRuntime,
    log: { warn: () => undefined },
  });
}

/** Runs `work` while `process.env` records every name looked up, and puts the real one back. */
async function recordingEnv(work: () => Promise<void>): Promise<string[]> {
  const original = Object.getOwnPropertyDescriptor(process, "env");
  if (original === undefined) throw new Error("process.env has no descriptor");
  const real = process.env;
  const names = new Set<string>();
  const note = (key: string | symbol): void => {
    names.add(typeof key === "string" ? key : "<symbol>");
  };
  const watched = new Proxy(real, {
    get: (target, key, receiver) => {
      note(key);
      return Reflect.get(target, key, receiver) as unknown;
    },
    has: (target, key) => {
      note(key);
      return Reflect.has(target, key);
    },
    ownKeys: (target) => {
      names.add("<ownKeys>");
      return Reflect.ownKeys(target);
    },
    getOwnPropertyDescriptor: (target, key) => {
      note(key);
      return Reflect.getOwnPropertyDescriptor(target, key);
    },
  });
  Object.defineProperty(process, "env", { ...original, value: watched });
  try {
    await work();
  } finally {
    Object.defineProperty(process, "env", original);
  }
  return [...names];
}

async function readEverything(
  connector: BusinessCentralConnector,
): Promise<void> {
  for (const kind of RECORD_KINDS) await connector.read(kind);
  await connector.readTogether(["items", "stockLevels"]);
  await connector.health();
}

describe("the adapter takes its configuration only from its settings", () => {
  let mock: StartedMock;
  let front: RealisticFront;
  let config: AppConfig;

  beforeAll(async () => {
    // Everything that listens is started first, before the environment is watched.
    mock = await startMock();
    front = await new RealisticFront(mock.base).start();
    config = AppConfig.fromEnv(envFor(front, mock));
  });
  afterAll(async () => {
    await front.stop();
    await mock.close();
  });

  it("reads nothing from process.env but what Node itself reads", async () => {
    const names = await recordingEnv(() =>
      readEverything(connectorFrom(config)),
    );
    const stray = names.filter((name) => !NODE_OWN.has(name));
    expect(stray).toEqual([]);
    expect(names.some((name) => name.startsWith("BC_"))).toBe(false);
    expect(names).not.toContain("SOME_OTHER_SECRET");
    expect(names).not.toContain("AWS_SECRET_ACCESS_KEY");
  });

  it("sends no sentinel, and only the configured credentials", async () => {
    const mark = front.requests.length;
    await readEverything(connectorFrom(config));
    const made: RecordedRequest[] = front.requests.slice(mark);
    expect(made.length).toBeGreaterThan(5);
    for (const request of made) {
      const wire = JSON.stringify(request);
      expect(wire).not.toContain(OTHER);
      expect(wire).not.toContain(AWS);
    }
    const [token] = made.filter((r) => r.path.endsWith("/oauth2/v2.0/token"));
    const form = new URLSearchParams(token?.body);
    expect(Object.fromEntries(form)).toEqual({
      grant_type: "client_credentials",
      client_id: mock.clientId,
      client_secret: mock.clientSecret,
      scope: "https://api.businesscentral.dynamics.com/.default",
    });
    for (const request of made.filter((r) => r !== token)) {
      expect(request.headers.authorization).toMatch(/^Bearer /);
      expect(request.body).toBe("");
    }
  });

  it("moves all of its traffic when only the two addresses change", async () => {
    const second = await startMock();
    const secondFront = await new RealisticFront(second.base).start();
    try {
      const moved = AppConfig.fromEnv({
        ...envFor(front, mock),
        BC_API_URL: `${secondFront.base}/v2.0/{tenant}/{environment}/api/v2.0`,
        BC_TOKEN_URL: `${secondFront.base}/{tenant}/oauth2/v2.0/token`,
        BC_CLIENT_ID: second.clientId,
        BC_CLIENT_SECRET: second.clientSecret,
      });
      const before = front.requests.length;
      await readEverything(connectorFrom(moved));
      expect(front.requests).toHaveLength(before);
      expect(secondFront.requests.length).toBeGreaterThan(5);
    } finally {
      await secondFront.stop();
      await second.close();
    }
  });
});
