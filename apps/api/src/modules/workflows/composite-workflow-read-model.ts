import { Inject, Injectable } from "@nestjs/common";
import {
  parseRecordNumber,
  type InboxRole,
  type UnmaskedOrderFlow,
  type UnmaskedWorkflowTask,
  type WorkflowReminder,
} from "@orderpilot/shared";
import { MockWorkflowReadModel } from "./mock-workflow-read-model.js";
import type { SprRecord } from "./mock/mock-sprs.js";
import { StoredWorkflowReadModel } from "./stored-workflow-read-model.js";
import { WorkflowReadModel } from "./workflow-read-model.js";
import type { RoleTask } from "./workflow-task.repository.js";

/**
 * A stored order's number is an OrderPilot record number, `SO-20261213-0001`,
 * and a sample's is not, `SO-0001`. A parse, not a prefix test, as area 1's
 * `CompositeOrderDirectory` does.
 */
function isStored(orderNo: string): boolean {
  return parseRecordNumber(orderNo) !== null;
}

/**
 * The read model the routes use: the samples' answers, and a stored order's
 * flow and task rows from `StoredWorkflowReadModel`. A stored order's tasks
 * are not listed here: `WorkflowsService` reads them from the task table and
 * asks `describe` for each, as it does for a task the machine opened on a
 * sample. Its SPRs and reminders are the samples' only: a stored order has
 * no suggested SPR (ADR 0049), and its notices come from the SLA sweep.
 */
@Injectable()
export class CompositeWorkflowReadModel extends WorkflowReadModel {
  constructor(
    @Inject(MockWorkflowReadModel) private readonly samples: WorkflowReadModel,
    @Inject(StoredWorkflowReadModel)
    private readonly stored: StoredWorkflowReadModel,
  ) {
    super();
  }

  tasksFor(role: InboxRole): Promise<UnmaskedWorkflowTask[]> {
    return this.samples.tasksFor(role);
  }

  taskById(id: string): Promise<UnmaskedWorkflowTask | null> {
    return this.samples.taskById(id);
  }

  flowOf(orderNo: string): Promise<UnmaskedOrderFlow | null> {
    return isStored(orderNo)
      ? this.stored.flowOf(orderNo)
      : this.samples.flowOf(orderNo);
  }

  sprByRecordNo(recordNo: string): Promise<SprRecord | null> {
    return this.samples.sprByRecordNo(recordNo);
  }

  sprByOrder(orderNo: string): Promise<SprRecord | null> {
    return this.samples.sprByOrder(orderNo);
  }

  describe(task: RoleTask, now: Date): Promise<UnmaskedWorkflowTask | null> {
    return isStored(task.orderRef)
      ? this.stored.describe(task, now)
      : this.samples.describe(task, now);
  }

  remindersFor(role: InboxRole): Promise<WorkflowReminder[]> {
    return this.samples.remindersFor(role);
  }
}
