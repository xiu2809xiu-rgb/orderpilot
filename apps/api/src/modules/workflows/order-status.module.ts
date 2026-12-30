import { Module } from "@nestjs/common";
import { AuditModule } from "../../audit/audit.module.js";
import { AppConfig } from "../../config/app-config.js";
import { GovernanceModule } from "../governance/governance.module.js";
import {
  DEFAULT_ORDER_FLOW_RULES,
  ORDER_FLOW_RULES,
} from "./domain/order-state-machine.js";
import { OrderWorkflowRepository } from "./order-workflow.repository.js";
import { OrderWorkflowService } from "./order-workflow.service.js";
import { WorkflowOrderStatusReader } from "./workflow-order-status-reader.js";

/**
 * The state machine and the reader of an order's status, apart from
 * `WorkflowsModule`. That one imports master data, and master data has to ask
 * where an order stands (#773): one module for both would be a cycle. The
 * repository stays inside.
 */
@Module({
  imports: [AuditModule, GovernanceModule],
  providers: [
    OrderWorkflowRepository,
    OrderWorkflowService,
    WorkflowOrderStatusReader,
    // The open rules are settings (A-21): a sales approval only while SALES_APPROVAL is on.
    {
      provide: ORDER_FLOW_RULES,
      inject: [AppConfig],
      useFactory: (config: AppConfig) => ({
        ...DEFAULT_ORDER_FLOW_RULES,
        salesApprovalRequired: config.workflows.salesApproval,
      }),
    },
  ],
  exports: [OrderWorkflowService, WorkflowOrderStatusReader, ORDER_FLOW_RULES],
})
export class OrderStatusModule {}
