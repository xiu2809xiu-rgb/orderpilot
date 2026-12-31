import { Module } from "@nestjs/common";
import { AuditModule } from "../../audit/audit.module.js";
import { Clock, SystemClock } from "../../common/clock.js";
import { syntheticSourceProvider } from "../../common/synthetic-source.js";
import { DocumentsModule } from "../documents/documents.module.js";
import { MasterDataModule } from "../master-data/master-data.module.js";
import { OrderDirectoryModule } from "../orders/directory/order-directory.module.js";
import { WorkflowsModule } from "../workflows/workflows.module.js";
import { AuditPackAuditor } from "./audit-pack.auditor.js";
import { AuditPacksController } from "./audit-packs.controller.js";
import { AuditPacksService } from "./audit-packs.service.js";
import { PackPlanner } from "./pack-planner.js";
import { SamplePapers } from "./sample-papers.js";

/**
 * Area 1: audit packs (P-94, ADR 0131). It writes nothing but its audit row. It
 * reads an order through the directory, a paper through the documents module,
 * and what happened through area 2's flow, each of which keeps its own rules.
 * No other module imports it.
 */
@Module({
  imports: [
    AuditModule,
    DocumentsModule,
    MasterDataModule,
    OrderDirectoryModule,
    WorkflowsModule,
  ],
  controllers: [AuditPacksController],
  providers: [
    syntheticSourceProvider,
    { provide: Clock, useClass: SystemClock },
    SamplePapers,
    PackPlanner,
    AuditPackAuditor,
    AuditPacksService,
  ],
})
export class AuditPacksModule {}
