import { Logger, Module } from "@nestjs/common";
import {
  SYNTHETIC_SOURCE,
  syntheticSourceProvider,
} from "../../common/synthetic-source.js";
import type { DatasetSource } from "../../common/synthetic-source.js";
import { AppConfig } from "../../config/app-config.js";
import { ConnectorFactory } from "./connector-factory.js";
import {
  DEFAULT_CONNECTOR_SETTINGS,
  type ConnectorSettings,
} from "./connector-settings.js";
import { SYSTEM_CONNECTOR } from "./system-connector.token.js";

/** What the Business Central source still reads from the synthetic set, said once at start. */
export const STILL_SYNTHETIC_WARNING =
  "MASTER_DATA_SOURCE=business-central: items, customers, vendors, vendor bank accounts and stock come from Business Central, but sales orders, purchase orders, SPRs and last agreed prices are still synthetic.";

export function connectorSettingsOf(config: AppConfig): ConnectorSettings {
  const { source, businessCentral } = config.masterData;
  if (source === "business-central" && businessCentral !== null) {
    return { source, businessCentral };
  }
  return DEFAULT_CONNECTOR_SETTINGS;
}

/**
 * The connector behind the port. Only `MasterDataModule` imports it, so
 * nobody else can call `read()` without `MasterDataService`'s role masking.
 * The status module sees the same object through `ConnectorProbeModule`, which
 * hands out a narrow `CONNECTOR_PROBE` and no reads.
 */
@Module({
  providers: [
    syntheticSourceProvider,
    {
      provide: SYSTEM_CONNECTOR,
      inject: [SYNTHETIC_SOURCE, AppConfig],
      useFactory: (source: DatasetSource, config: AppConfig) => {
        const settings = connectorSettingsOf(config);
        if (settings.source === "business-central") {
          new Logger("Connectors").warn(STILL_SYNTHETIC_WARNING);
        }
        return new ConnectorFactory().create(settings, { source });
      },
    },
  ],
  exports: [SYSTEM_CONNECTOR],
})
export class ConnectorsModule {}
