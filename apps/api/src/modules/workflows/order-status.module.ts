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
import { StockSprRepository } from "./stock-spr.repository.js";
import { WorkflowOrderStatusReader } from "./workflow-order-status-reader.js";
import { WorkflowSprStatusReader } from "./workflow-spr-status-reader.js";

/**
 * The state machine and the readers of an order's and an SPR's status, apart
 * from `WorkflowsModule`. That one imports master data, and master data has to
 * ask where an order stands (#773) and who holds an item's SPRs (#251): one
 * module for both would be a cycle. The repositories stay inside.
 */
@Module({
  imports: [AuditModule, GovernanceModule],
  providers: [
    OrderWorkflowRepository,
    OrderWorkflowService,
    WorkflowOrderStatusReader,
    StockSprRepository,
    WorkflowSprStatusReader,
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
  exports: [
    OrderWorkflowService,
    WorkflowOrderStatusReader,
    WorkflowSprStatusReader,
    ORDER_FLOW_RULES,
  ],
})
export class OrderStatusModule {}
