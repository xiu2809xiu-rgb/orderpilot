import { Module } from "@nestjs/common";
import { CONNECTOR_PROBE } from "./connector-probe.js";
import { ConnectorsModule } from "./connectors.module.js";
import { SYSTEM_CONNECTOR } from "./system-connector.token.js";

/**
 * The connector, seen through `CONNECTOR_PROBE` only. A module that imports
 * this one cannot inject `SYSTEM_CONNECTOR`, so it cannot read records. It is
 * the same object `MasterDataModule` reads through, not a second one: two
 * would mean two token flows and two caches.
 */
@Module({
  imports: [ConnectorsModule],
  providers: [{ provide: CONNECTOR_PROBE, useExisting: SYSTEM_CONNECTOR }],
  exports: [CONNECTOR_PROBE],
})
export class ConnectorProbeModule {}
