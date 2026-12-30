import { Module } from "@nestjs/common";
import { AuditModule } from "../../audit/audit.module.js";
import { UsersModule } from "../../users/users.module.js";
import { DocumentsModule } from "../documents/documents.module.js";
import { MasterDataModule } from "../master-data/master-data.module.js";
import { WorkflowOrderHandoff } from "../workflows/workflow-order-handoff.js";
import { WorkflowsModule } from "../workflows/workflows.module.js";
import { ConfirmedLinesCompleter } from "./confirmed-lines.completer.js";
import { OrderDirectoryModule } from "./directory/order-directory.module.js";
import { OrderHandoff } from "./domain/order-handoff.js";
import { OrderMasking } from "./domain/order-masking.js";
import { OrderAttachmentRepository } from "./order-attachment.repository.js";
import { OrderAttachmentService } from "./order-attachment.service.js";
import { OrderMatchesService } from "./order-matches.service.js";
import { OrderNumberAllocator } from "./order-number.allocator.js";
import { OrderSeedService } from "./order-seed.service.js";
import { OrderSourceGate } from "./order-source.gate.js";
import { OrderSourceReadService } from "./order-source-read.service.js";
import { OrdersController } from "./orders.controller.js";
import { OrdersService } from "./orders.service.js";
import { OrdersWriteService } from "./orders-write.service.js";
import { PoRevisionService } from "./po-revision.service.js";
import { PoVersionRepository } from "./po-version.repository.js";
import { PoVersionsController } from "./po-versions.controller.js";
import { PoVersionsService } from "./po-versions.service.js";

/**
 * Area 1: orders. The reader, the list, the draft writes (ADR 0047) and the
 * PO versions of a submitted order (ADR 0074).
 */
@Module({
  imports: [
    OrderDirectoryModule,
    MasterDataModule,
    WorkflowsModule,
    AuditModule,
    UsersModule,
    DocumentsModule,
  ],
  controllers: [OrdersController, PoVersionsController],
  providers: [
    OrdersService,
    OrdersWriteService,
    PoRevisionService,
    PoVersionsService,
    PoVersionRepository,
    OrderNumberAllocator,
    OrderSeedService,
    OrderMatchesService,
    OrderAttachmentRepository,
    OrderAttachmentService,
    OrderSourceGate,
    OrderSourceReadService,
    ConfirmedLinesCompleter,
    OrderMasking,
    // Area 2 binds its class under this token with one line (ADR 0072).
    { provide: OrderHandoff, useExisting: WorkflowOrderHandoff },
  ],
  // OrdersService only reads. OrdersWriteService stays inside this module, so a
  // module that imports OrdersModule (Spark does, for its read-only tools)
  // cannot inject anything that writes an order.
  exports: [OrderDirectoryModule, OrderNumberAllocator, OrdersService],
})
export class OrdersModule {}
