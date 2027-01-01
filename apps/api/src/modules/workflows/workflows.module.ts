import { Module } from "@nestjs/common";
import { AuditModule } from "../../audit/audit.module.js";
import { RolePermissionRepository } from "../../auth/role-permission.repository.js";
import { syntheticSourceProvider } from "../../common/synthetic-source.js";
import { QueueModule } from "../../queue/queue.module.js";
import { UsersModule } from "../../users/users.module.js";
import { GovernanceModule } from "../governance/governance.module.js";
import { MasterDataModule } from "../master-data/master-data.module.js";
import { OrderDirectoryModule } from "../orders/directory/order-directory.module.js";
import { CompositeWorkflowReadModel } from "./composite-workflow-read-model.js";
import { CommandReplayService } from "./command-replay.service.js";
import { ApprovalOverdueNotifier } from "./domain/approval-overdue-notifier.js";
import { ApprovalPolicy } from "./domain/approval-policy.js";
import { SprHandoff } from "./domain/spr-handoff.js";
import { DocumentConfigRepository } from "./document-config.repository.js";
import { LogApprovalOverdueNotifier } from "./mock/log-approval-overdue-notifier.js";
import { MockApprovalPolicy } from "./mock/mock-approval-policy.js";
import { MockDecisionOverlay } from "./mock/mock-decision-overlay.js";
import { MockWorkflowActions } from "./mock/mock-workflow-actions.js";
import { MockWorkflowReadModel } from "./mock-workflow-read-model.js";
import { OrderRecordReader } from "./order-record-reader.js";
import { OrderStatusModule } from "./order-status.module.js";
import { OrderWorkflowRepository } from "./order-workflow.repository.js";
import { PaymentConfirmationRepository } from "./payment-confirmation.repository.js";
import { PiIssueService } from "./pi-issue.service.js";
import { SalesApprovalService } from "./sales-approval.service.js";
import { StockCheckService } from "./stock-check.service.js";
import { ShortStockCancelService } from "./short-stock-cancel.service.js";
import { PiRecordRepository } from "./pi-record.repository.js";
import { RunningPayments } from "./running-payments.js";
import { RunningTaskActions } from "./running-task-actions.js";
import { SprApprovalService } from "./spr-approval.service.js";
import { SprFlowService } from "./spr-flow.service.js";
import { SprRaiseService } from "./spr-raise.service.js";
import { SprRecordRepository } from "./spr-record.repository.js";
import { SprRoutingService } from "./spr-routing.service.js";
import { SprTaskService } from "./spr-task.service.js";
import { StockCheckReader } from "./stock-check-reader.js";
import { StockSprRepository } from "./stock-spr.repository.js";
import { StoredWorkflowReadModel } from "./stored-workflow-read-model.js";
import { TaskSlaService } from "./task-sla.service.js";
import { TaskSweepService } from "./task-sweep.service.js";
import { WorkflowCheckReporter } from "./workflow-check-reporter.js";
import { WorkflowOrderHandoff } from "./workflow-order-handoff.js";
import { WorkflowSprHandoff } from "./workflow-spr-handoff.js";
import { WorkflowCommandRepository } from "./workflow-command.repository.js";
import { WorkflowNoticeRepository } from "./workflow-notice.repository.js";
import { WorkflowSweepJob } from "./workflow-sweep.job.js";
import { WorkflowTaskRepository } from "./workflow-task.repository.js";
import { RecordNumberRepository } from "./record-number.repository.js";
import { RecordNumberService } from "./record-number.service.js";
import { WorkflowReadModel } from "./workflow-read-model.js";
import { WorkflowsController } from "./workflows.controller.js";
import { WorkflowsService } from "./workflows.service.js";

/**
 * Area 2: workflows and approvals (Azri). The base binds two ports to mocks:
 * the read model (typed data from the synthetic dataset) and area 4's approval
 * policy. Each is swapped by providing a real class under the same token. The
 * mock commands and their overlay stay until a route calls OrderWorkflowService,
 * which runs the state machine (C-2) and is what other areas read status from.
 */
@Module({
  // Neither the order directory nor master data imports this module, so neither makes a cycle.
  imports: [
    AuditModule,
    GovernanceModule,
    MasterDataModule,
    OrderDirectoryModule,
    OrderStatusModule,
    QueueModule,
    UsersModule,
  ],
  controllers: [WorkflowsController],
  providers: [
    WorkflowsService,
    MockDecisionOverlay,
    MockWorkflowActions,
    syntheticSourceProvider,
    DocumentConfigRepository,
    RecordNumberRepository,
    RecordNumberService,
    // Stateless, so a second instance beside OrderStatusModule's is harmless.
    OrderWorkflowRepository,
    SprRecordRepository,
    // An SPR raised from stock, which has a workflow of its own (#251, point 1).
    // Stateless too, and OrderStatusModule's reader has its own.
    StockSprRepository,
    { provide: SprHandoff, useClass: WorkflowSprHandoff },
    SprTaskService,
    SprFlowService,
    SprApprovalService,
    SprRaiseService,
    RunningTaskActions,
    PaymentConfirmationRepository,
    PiRecordRepository,
    PiIssueService,
    SalesApprovalService,
    StockCheckService,
    ShortStockCancelService,
    WorkflowOrderHandoff,
    RunningPayments,
    CommandReplayService,
    WorkflowCommandRepository,
    SprRoutingService,
    WorkflowTaskRepository,
    WorkflowNoticeRepository,
    TaskSlaService,
    TaskSweepService,
    WorkflowSweepJob,
    // Stateless, so a second instance beside AuthModule's is harmless.
    RolePermissionRepository,
    WorkflowCheckReporter,
    MockWorkflowReadModel,
    StoredWorkflowReadModel,
    StockCheckReader,
    OrderRecordReader,
    { provide: WorkflowReadModel, useClass: CompositeWorkflowReadModel },
    { provide: ApprovalPolicy, useClass: MockApprovalPolicy },
    // P-100 swaps this for the mail sender, to Mailpit only (#251, point 3).
    {
      provide: ApprovalOverdueNotifier,
      useClass: LogApprovalOverdueNotifier,
    },
  ],
  exports: [
    // The state machine and the reader of an order's status.
    OrderStatusModule,
    RecordNumberService,
    WorkflowCheckReporter,
    WorkflowOrderHandoff,
    // For the SPR form (area 1, P-60), whose module imports this one.
    SprHandoff,
    // What is on record of an order, for the index of an audit pack (ADR 0131).
    OrderRecordReader,
  ],
})
export class WorkflowsModule {}
