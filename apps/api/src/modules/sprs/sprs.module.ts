import { Module } from "@nestjs/common";
import { AuditModule } from "../../audit/audit.module.js";
import { Clock, SystemClock } from "../../common/clock.js";
import { MasterDataModule } from "../master-data/master-data.module.js";
import { WorkflowsModule } from "../workflows/workflows.module.js";
import { SprDirectoryModule } from "./directory/spr-directory.module.js";
import { SprDraftsService } from "./spr-drafts.service.js";
import { SprNumberAllocator } from "./spr-number.allocator.js";
import { SprsController } from "./sprs.controller.js";
import { SprsService } from "./sprs.service.js";

/**
 * Area 1: every stock purchase requisition in one list, and the drafts that a
 * person writes (ADR 0135, ADR 0140). It takes its numbers from area 2, and
 * nothing there leads back here.
 */
@Module({
  imports: [SprDirectoryModule, MasterDataModule, WorkflowsModule, AuditModule],
  controllers: [SprsController],
  providers: [
    { provide: Clock, useClass: SystemClock },
    SprNumberAllocator,
    SprDraftsService,
    SprsService,
  ],
})
export class SprsModule {}
