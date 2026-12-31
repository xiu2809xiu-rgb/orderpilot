import { Module } from "@nestjs/common";
import { AuditModule } from "../../audit/audit.module.js";
import { syntheticSourceProvider } from "../../common/synthetic-source.js";
import { UsersModule } from "../../users/users.module.js";
import { AiModule } from "../ai/ai.module.js";
import { MailModule } from "../mail/mail.module.js";
import { OrdersModule } from "../orders/orders.module.js";
import { WorkflowsModule } from "../workflows/workflows.module.js";
import { DraftAccess } from "./draft-access.js";
import { DraftAiService } from "./draft-ai.service.js";
import { DraftAuditor } from "./draft-auditor.js";
import { DraftOrderReader } from "./draft-order.reader.js";
import { DraftRepository } from "./draft.repository.js";
import { DraftSendService } from "./draft-send.service.js";
import { DraftViews } from "./draft-views.js";
import { DraftsController } from "./drafts.controller.js";
import { DraftMockScripts } from "./drafts.mock-script.js";
import { DraftsService } from "./drafts.service.js";

/**
 * Area 1: drafts of customer messages (P-87, ADR 0104). It reads an order
 * through the orders reader and the workflow's status reader, asks the AI
 * gateway for a text on a person's action. Only DraftSendService holds the
 * mail port, and it sends to Mailpit alone, for a person who holds
 * drafts.send. No customer receives anything.
 */
@Module({
  imports: [
    AiModule,
    AuditModule,
    MailModule,
    OrdersModule,
    UsersModule,
    WorkflowsModule,
  ],
  controllers: [DraftsController],
  providers: [
    syntheticSourceProvider,
    DraftRepository,
    DraftOrderReader,
    DraftAuditor,
    DraftAccess,
    DraftViews,
    DraftAiService,
    DraftMockScripts,
    DraftsService,
    DraftSendService,
  ],
})
export class DraftsModule {}
