import { Module } from "@nestjs/common";
import { AuditModule } from "../../../audit/audit.module.js";
import { Clock, SystemClock } from "../../../common/clock.js";
import { ConnectorsModule } from "../connectors.module.js";
import { ApprovalGate } from "./approval-gate.js";
import { ConnectorWriteService } from "./connector-write.service.js";
import { WriteApprovalRepository } from "./write-approval.repository.js";
import { WriteApprovalService } from "./write-approval.service.js";
import { WriteRefusals } from "./write-refusals.js";

/**
 * The write path of the connector: an approval record, its service, and the
 * one-time claim. It imports `ConnectorsModule` for the connector, and
 * `MasterDataModule` does not import it, so the readers can never write. It
 * has no controller: each story that writes brings its own route, guarded by
 * its own permission and by area 4's policy. The database module is global.
 */
@Module({
  imports: [ConnectorsModule, AuditModule],
  providers: [
    WriteApprovalRepository,
    ApprovalGate,
    WriteRefusals,
    WriteApprovalService,
    ConnectorWriteService,
    { provide: Clock, useClass: SystemClock },
  ],
  exports: [WriteApprovalService, ConnectorWriteService],
})
export class ConnectorWritesModule {}
