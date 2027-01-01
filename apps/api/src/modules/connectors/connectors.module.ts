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
import {
  CONNECTOR_WRITE_SETTINGS,
  type ConnectorWriteSettings,
} from "./writes/connector-write-settings.js";

/** What the Business Central source still reads from the synthetic set, said once at start. */
export const STILL_SYNTHETIC_WARNING =
  "MASTER_DATA_SOURCE=business-central: items, customers, vendors, vendor bank accounts and stock come from Business Central, but sales orders, purchase orders, SPRs, last agreed prices and the units each item sold are still synthetic.";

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
    {
      // The composition root hands the write path its setting, since nothing else here may read the config.
      provide: CONNECTOR_WRITE_SETTINGS,
      inject: [AppConfig],
      useFactory: (config: AppConfig): ConnectorWriteSettings => ({
        approvalMinutes: config.connectors.writeApprovalMinutes,
      }),
    },
  ],
  exports: [SYSTEM_CONNECTOR, CONNECTOR_WRITE_SETTINGS],
})
export class ConnectorsModule {}
