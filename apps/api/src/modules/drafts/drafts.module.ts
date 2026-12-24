import { Module } from "@nestjs/common";
import { AuditModule } from "../../audit/audit.module.js";
import { AiModule } from "../ai/ai.module.js";
import { OrdersModule } from "../orders/orders.module.js";
import { WorkflowsModule } from "../workflows/workflows.module.js";
import { DraftAccess } from "./draft-access.js";
import { DraftAiService } from "./draft-ai.service.js";
import { DraftAuditor } from "./draft-auditor.js";
import { DraftOrderReader } from "./draft-order.reader.js";
import { DraftRepository } from "./draft.repository.js";
import { DraftsController } from "./drafts.controller.js";
import { DraftMockScripts } from "./drafts.mock-script.js";
import { DraftsService } from "./drafts.service.js";

/**
 * Area 1: drafts of customer messages (P-87, ADR 0104). It reads an order
 * through the orders reader and the workflow's status reader, asks the AI
 * gateway for a text on a person's action, and holds no way to send
 * anything: that is a later step, behind its own permission.
 */
@Module({
  imports: [AiModule, AuditModule, OrdersModule, WorkflowsModule],
  controllers: [DraftsController],
  providers: [
    DraftRepository,
    DraftOrderReader,
    DraftAuditor,
    DraftAccess,
    DraftAiService,
    DraftMockScripts,
    DraftsService,
  ],
})
export class DraftsModule {}
