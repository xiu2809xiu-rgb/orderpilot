import { Module } from "@nestjs/common";
import {
  SYNTHETIC_SOURCE,
  syntheticSourceProvider,
} from "../../common/synthetic-source.js";
import type { DatasetSource } from "../../common/synthetic-source.js";
import { ConnectorFactory } from "./connector-factory.js";
import { DEFAULT_CONNECTOR_SETTINGS } from "./connector-settings.js";
import { SYSTEM_CONNECTOR } from "./system-connector.token.js";

/**
 * The connector behind the port. Only `MasterDataModule` imports it, so
 * nobody else can call `read()` without `MasterDataService`'s role masking.
 */
@Module({
  providers: [
    syntheticSourceProvider,
    {
      provide: SYSTEM_CONNECTOR,
      inject: [SYNTHETIC_SOURCE],
      useFactory: (source: DatasetSource) =>
        new ConnectorFactory().create(DEFAULT_CONNECTOR_SETTINGS, { source }),
    },
  ],
  exports: [SYSTEM_CONNECTOR],
})
export class ConnectorsModule {}
