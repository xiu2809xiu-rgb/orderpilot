import { Logger } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { createSyntheticDataset } from "@orderpilot/synthetic-data";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Secret } from "../../common/secret.js";
import { AppConfig } from "../../config/app-config.js";
import { ConfigModule } from "../../config/config.module.js";
import { baseEnv } from "../../../test/support/base-env.js";
import { CachingConnector } from "./caching-connector.js";
import type { BusinessCentralSettings } from "./business-central/business-central-settings.js";
import { ConnectorFactory } from "./connector-factory.js";
import {
  ConnectorsModule,
  STILL_SYNTHETIC_WARNING,
} from "./connectors.module.js";
import type { SystemConnector } from "./domain/system-connector.js";
import { OfflineConnector } from "./offline/offline-connector.js";
import { SYSTEM_CONNECTOR } from "./system-connector.token.js";

const dataset = createSyntheticDataset();
const settings = (mock: boolean): BusinessCentralSettings => ({
  apiUrl: "http://127.0.0.1:1/api/v2.0",
  tokenUrl: "http://127.0.0.1:1/token",
  scope: "s",
  company: "SPECTRA-MOCK",
  clientId: "id",
  clientSecret: new Secret("made-up-secret"),
  timeoutMs: 500,
  maxAttempts: 1,
  operationDeadlineMs: 1000,
  maxRows: 1000,
  cacheSeconds: 0,
  mock,
});

describe("ConnectorFactory", () => {
  const factory = new ConnectorFactory();

  it("builds the offline connector for synthetic", () => {
    const connector = factory.create(
      { source: "synthetic" },
      { source: () => dataset },
    );
    expect(connector).toBeInstanceOf(OfflineConnector);
    expect(connector).not.toBeInstanceOf(CachingConnector);
  });

  it("builds the adapter for business-central, labelled by its mock flag", () => {
    const mock = factory.create(
      { source: "business-central", businessCentral: settings(true) },
      { source: () => dataset },
    );
    expect(mock).toBeInstanceOf(CachingConnector);
    expect(mock.id).toBe("business-central");
    expect(mock.mock).toBe(true);
    expect(mock.label).toBe("Mock Business Central (Synthetic demo data)");
    const real = factory.create(
      { source: "business-central", businessCentral: settings(false) },
      { source: () => dataset },
    );
    expect(real.mock).toBe(false);
    expect(real.label).toBe("Business Central");
  });
});

describe("ConnectorsModule", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function connectorFor(
    env: NodeJS.ProcessEnv,
  ): Promise<SystemConnector> {
    const module = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot(AppConfig.fromEnv(env), "script"),
        ConnectorsModule,
      ],
    }).compile();
    return module.get<SystemConnector>(SYSTEM_CONNECTOR);
  }

  it("builds the offline connector and says nothing by default", async () => {
    const warn = vi
      .spyOn(Logger.prototype, "warn")
      .mockImplementation(() => undefined);
    const connector = await connectorFor(baseEnv());
    expect(connector.id).toBe("offline");
    expect(warn).not.toHaveBeenCalledWith(STILL_SYNTHETIC_WARNING);
  });

  it("builds the adapter from the config and warns once what is still synthetic", async () => {
    const warn = vi
      .spyOn(Logger.prototype, "warn")
      .mockImplementation(() => undefined);
    const connector = await connectorFor(
      baseEnv({
        MASTER_DATA_SOURCE: "business-central",
        BC_API_URL: "http://127.0.0.1:1/api/v2.0",
        BC_TOKEN_URL: "http://127.0.0.1:1/token",
        BC_COMPANY: "SPECTRA-MOCK",
        BC_CLIENT_ID: "id",
        BC_CLIENT_SECRET: "made-up-secret",
      }),
    );
    expect(connector.id).toBe("business-central");
    const said = warn.mock.calls.filter(
      ([message]) => message === STILL_SYNTHETIC_WARNING,
    );
    expect(said).toHaveLength(1);
    for (const kind of [
      "sales orders",
      "purchase orders",
      "SPRs",
      "last agreed prices",
      "the units each item sold",
    ]) {
      expect(STILL_SYNTHETIC_WARNING).toContain(kind);
    }
  });
});
