import { Module } from "@nestjs/common";
import { AuditModule } from "../../../audit/audit.module.js";
import { Clock, SystemClock } from "../../../common/clock.js";
import { MonitoringModule } from "../../monitoring/monitoring.module.js";
import { ConnectorProbeModule } from "../connector-probe.module.js";
import { ConnectorStatusRepository } from "./connector-status.repository.js";
import { ConnectorStatusService } from "./connector-status.service.js";
import { ConnectorsController } from "./connectors.controller.js";

/**
 * The connectors page's side of the API. It imports the probe module and not
 * `ConnectorsModule`, so it holds the narrow `CONNECTOR_PROBE` and cannot
 * inject the connector that reads records.
 */
@Module({
  imports: [ConnectorProbeModule, MonitoringModule, AuditModule],
  controllers: [ConnectorsController],
  providers: [
    ConnectorStatusRepository,
    ConnectorStatusService,
    { provide: Clock, useClass: SystemClock },
  ],
})
export class ConnectorStatusModule {}
