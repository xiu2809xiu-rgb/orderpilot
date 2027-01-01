import { Inject, Injectable } from "@nestjs/common";
import {
  DEFAULT_TASK_SLAS,
  taskKindSchema,
  type OrderStatus,
  type Role,
  type TaskKind,
  type TaskSla,
  type TaskSlaChange,
} from "@orderpilot/shared";
import { z } from "zod";
import { Database } from "../../database/database.js";
import { Prisma } from "../../generated/prisma/client.js";
import { SPR_FLOW } from "./domain/spr-flow.js";
import { scheduleOf } from "./domain/task-schedule.js";

/** Whose step a task is: an order's, or that of an SPR with a flow of its own. */
export type TaskFlow = "order" | "spr";

export interface OpenTask {
  readonly id: string;
  readonly instanceId: string;
  readonly flow: TaskFlow;
  /** The order's number, or the SPR's own on its own flow. */
  readonly orderRef: string;
  readonly kind: TaskKind;
  readonly title: string;
  readonly assigneeRole: Role;
  readonly createdAt: Date;
  readonly dueAt: Date;
  /** The record it is about, such as the SPR. */
  readonly recordNo: string | null;
}

/** Only orders the state machine runs. A seeded sample has no facts, and its due dates are fixtures. */
const ON_A_RUNNING_ORDER = { instance: { facts: { not: Prisma.DbNull } } };

/**
 * The status in which a kind of task can be acted on. On a held order nobody can
 * decide, so telling them "nobody has acted" would be false. Later steps add a
 * row here as the machine starts creating their tasks.
 */
const ACTIONABLE_IN: Partial<Record<TaskKind, readonly OrderStatus[]>> = {
  CHECK_STOCK: ["Confirmed"],
  // The short-stock hold is the one hold someone can act on: Support asks for
  // the revised PO. It needs that hold too: see `NEEDS_HOLD`.
  REQUEST_PO_REVISION: ["OnHold"],
  RAISE_SPR: ["StockChecked"],
  APPROVE_SPR: ["AwaitingSpr"],
  PLACE_VENDOR_PO: ["SprApproved"],
  SEND_PI: ["StockChecked", "SprApproved"],
  CONFIRM_PAYMENT: ["AwaitingPayment"],
  // Paid once the prepayment is in, or still waiting when none was due.
  PACK_ORDER: ["Paid", "AwaitingPayment"],
};

/**
 * A kind of task that lives only while its order has this hold. Held for
 * anything else, nobody can act on it, so no reminder or escalation runs.
 */
const NEEDS_HOLD: Partial<Record<TaskKind, string>> = {
  REQUEST_PO_REVISION: "stock",
};

const heldFactsSchema = z.object({ holds: z.array(z.string()) });

/** The holds in an order's stored facts; none when they do not say. */
function holdsOf(facts: unknown): readonly string[] {
  const parsed = heldFactsSchema.safeParse(facts);
  return parsed.success ? parsed.data.holds : [];
}

/** What a task's workflow says of it, beside the task's own row. */
const WORKFLOW_OF_TASK = {
  orderRef: true,
  status: true,
  facts: true,
  definition: { select: { key: true } },
} as const;

interface TaskWorkflow {
  readonly status: string;
  readonly facts: unknown;
  readonly definition: { readonly key: string };
}

function flowOf({ definition }: Pick<TaskWorkflow, "definition">): TaskFlow {
  return definition.key === SPR_FLOW.key ? "spr" : "order";
}

/**
 * Whether a task of this kind can be acted on where its order is now. On an
 * SPR's own flow it always can: nothing holds an SPR, and its task moves with
 * its status in one transaction.
 */
function actionableIn(kind: TaskKind, workflow: TaskWorkflow): boolean {
  const { status, facts } = workflow;
  if (flowOf(workflow) === "spr") return true;
  const statuses: readonly string[] | undefined = ACTIONABLE_IN[kind];
  if (statuses && !statuses.includes(status)) return false;
  const hold = NEEDS_HOLD[kind];
  return hold === undefined || holdsOf(facts).includes(hold);
}

/** One task on an order the state machine runs, read by its id. */
export interface StoredTask {
  readonly id: string;
  readonly flow: TaskFlow;
  readonly orderRef: string;
  readonly kind: TaskKind;
  readonly title: string;
  readonly assigneeRole: Role;
  readonly recordNo: string | null;
  readonly open: boolean;
}

/** One of a role's tasks on a running order, and whether it is still to do. */
export interface RoleTask {
  readonly id: string;
  readonly flow: TaskFlow;
  readonly orderRef: string;
  readonly kind: TaskKind;
  readonly title: string;
  readonly assigneeRole: Role;
  readonly createdAt: Date;
  readonly dueAt: Date;
  readonly open: boolean;
}

/** A task a move of the order opens, as `openTask` needs it. */
export interface TaskToOpen {
  readonly orderRef: string;
  readonly kind: TaskKind;
  readonly title: string;
  readonly assigneeRole: Role;
  /** The record it is about, such as the SPR, so its page opens from the task. */
  readonly recordNo: string | null;
  readonly now: Date;
  readonly dueAt: Date;
}

function openedAs(task: TaskToOpen) {
  return {
    title: task.title,
    assigneeRole: task.assigneeRole,
    recordNo: task.recordNo,
    status: "OPEN" as const,
    completedAt: null,
    createdAt: task.now,
    dueAt: task.dueAt,
  };
}

/**
 * Tasks on the orders the state machine runs and on the SPRs with a flow of
 * their own, and the settings that time them.
 */
@Injectable()
export class WorkflowTaskRepository {
  constructor(@Inject(Database) private readonly database: Database) {}

  async open(): Promise<OpenTask[]> {
    const rows = await this.database.client.workflowTask.findMany({
      where: { status: "OPEN", ...ON_A_RUNNING_ORDER },
      select: {
        id: true,
        instanceId: true,
        kind: true,
        title: true,
        assigneeRole: true,
        createdAt: true,
        dueAt: true,
        recordNo: true,
        instance: { select: WORKFLOW_OF_TASK },
      },
    });
    return rows.flatMap((row) => {
      const kind = taskKindSchema.safeParse(row.kind);
      return kind.success && actionableIn(kind.data, row.instance)
        ? [
            {
              id: row.id,
              instanceId: row.instanceId,
              flow: flowOf(row.instance),
              orderRef: row.instance.orderRef,
              kind: kind.data,
              title: row.title,
              assigneeRole: row.assigneeRole,
              createdAt: row.createdAt,
              dueAt: row.dueAt,
              recordNo: row.recordNo,
            },
          ]
        : [];
    });
  }

  async isOpen(id: string): Promise<boolean> {
    const count = await this.database.client.workflowTask.count({
      where: { id, status: "OPEN" },
    });
    return count === 1;
  }

  /**
   * Opens a kind of task on an order, from now: its row again when the order has
   * one, so an undo and a redo never leave two, and a new row the first time.
   */
  async openTask(task: TaskToOpen): Promise<void> {
    const client = this.database.client;
    const instanceId = await this.instanceOf(task.orderRef);
    const existing = await client.workflowTask.findFirst({
      where: { instanceId, kind: task.kind },
      select: { id: true },
    });
    if (existing) {
      await client.workflowTask.update({
        where: { id: existing.id },
        data: openedAs(task),
      });
    } else {
      await this.addTask(task);
    }
  }

  /** Opens a task as a row of its own, beside any earlier one of its kind. */
  async addTask(task: TaskToOpen): Promise<void> {
    const instanceId = await this.instanceOf(task.orderRef);
    await this.database.client.workflowTask.create({
      data: { ...openedAs(task), instanceId, kind: task.kind },
    });
  }

  private async instanceOf(orderRef: string): Promise<string> {
    const instance = await this.database.client.workflowInstance.findFirst({
      where: { orderRef },
      select: { id: true },
    });
    if (!instance) throw new Error(`No workflow for ${orderRef}`);
    return instance.id;
  }

  /** When a task of this kind opened now falls due: the stored setting, else the default. */
  async dueFor(kind: TaskKind, now: Date): Promise<Date> {
    const sla =
      (await this.slas()).find((entry) => entry.taskKind === kind) ??
      DEFAULT_TASK_SLAS.find((entry) => entry.taskKind === kind);
    return sla ? scheduleOf(now, sla).dueAt : now;
  }

  /**
   * The task with this id when its order runs on the state machine, open or
   * done, or null: for a sample the machine never ran, the mock answers instead.
   */
  async running(id: string): Promise<StoredTask | null> {
    const row = await this.database.client.workflowTask.findFirst({
      where: { id, ...ON_A_RUNNING_ORDER },
      select: {
        id: true,
        kind: true,
        title: true,
        assigneeRole: true,
        recordNo: true,
        status: true,
        instance: { select: WORKFLOW_OF_TASK },
      },
    });
    const kind = taskKindSchema.safeParse(row?.kind);
    if (!row || !kind.success) return null;
    return {
      id: row.id,
      flow: flowOf(row.instance),
      orderRef: row.instance.orderRef,
      kind: kind.data,
      title: row.title,
      assigneeRole: row.assigneeRole,
      recordNo: row.recordNo,
      open: row.status === "OPEN",
    };
  }

  /** Marks one task done, or open again, by its id. */
  async setOpenById(id: string, open: boolean, now: Date): Promise<void> {
    await this.database.client.workflowTask.update({
      where: { id },
      data: open
        ? { status: "OPEN", completedAt: null }
        : { status: "DONE", completedAt: now },
    });
  }

  /**
   * A role's tasks on the orders the state machine runs, open or done. For those
   * orders this, not the sample data, says whether a task is still to do: a task
   * counts as open only while the order is where it can be acted on.
   */
  async forRole(role: Role): Promise<RoleTask[]> {
    const rows = await this.database.client.workflowTask.findMany({
      where: { assigneeRole: role, ...ON_A_RUNNING_ORDER },
      select: {
        id: true,
        kind: true,
        title: true,
        status: true,
        createdAt: true,
        dueAt: true,
        instance: { select: WORKFLOW_OF_TASK },
      },
    });
    return rows.flatMap((row) => {
      const kind = taskKindSchema.safeParse(row.kind);
      if (!kind.success) return [];
      return [
        {
          id: row.id,
          flow: flowOf(row.instance),
          orderRef: row.instance.orderRef,
          kind: kind.data,
          title: row.title,
          assigneeRole: role,
          createdAt: row.createdAt,
          dueAt: row.dueAt,
          open: row.status === "OPEN" && actionableIn(kind.data, row.instance),
        },
      ];
    });
  }

  /** The open task of a kind on an order, or null. */
  async openOf(
    orderRef: string,
    kind: TaskKind,
  ): Promise<{ id: string; dueAt: Date; createdAt: Date } | null> {
    return this.database.client.workflowTask.findFirst({
      where: {
        kind,
        status: "OPEN",
        instance: { orderRef, facts: { not: Prisma.DbNull } },
      },
      select: { id: true, dueAt: true, createdAt: true },
    });
  }

  /** Gives an order's task of this kind back, on its original clock: undoing a decision does. */
  async reopen(orderRef: string, kind: TaskKind): Promise<void> {
    await this.database.client.workflowTask.updateMany({
      where: { kind, instance: { orderRef } },
      data: { status: "OPEN", completedAt: null },
    });
  }

  /** The same where each round has a row of its own: only the newest comes back. */
  async reopenLast(orderRef: string, kind: TaskKind): Promise<void> {
    const client = this.database.client;
    const last = await client.workflowTask.findFirst({
      where: { kind, instance: { orderRef } },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    });
    if (!last) throw new Error(`${orderRef} never had a ${kind} task`);
    await client.workflowTask.update({
      where: { id: last.id },
      data: { status: "OPEN", completedAt: null },
    });
  }

  /**
   * Closes the open tasks of these kinds on an order, which is what stops their
   * reminders. A task already done keeps its own completion time (#402).
   */
  async closeIfOpen(
    orderRef: string,
    kinds: readonly TaskKind[],
    now: Date,
  ): Promise<void> {
    await this.database.client.workflowTask.updateMany({
      where: {
        kind: { in: [...kinds] },
        status: "OPEN",
        instance: { orderRef },
      },
      data: { status: "DONE", completedAt: now },
    });
  }

  /** A cancelled order's open tasks are cancelled with it; done ones stay done. */
  async cancelOpen(orderRef: string, now: Date): Promise<void> {
    await this.database.client.workflowTask.updateMany({
      where: { status: "OPEN", instance: { orderRef } },
      data: { status: "CANCELLED", completedAt: now },
    });
  }

  async slas(): Promise<TaskSla[]> {
    const rows = await this.database.client.workflowTaskSla.findMany({
      orderBy: { taskKind: "asc" },
    });
    return rows.flatMap((row) => {
      const taskKind = taskKindSchema.safeParse(row.taskKind);
      return taskKind.success
        ? [
            {
              taskKind: taskKind.data,
              dueAfterMinutes: row.dueAfterMinutes,
              remindBeforeMinutes: row.remindBeforeMinutes,
              escalateAfterMinutes: row.escalateAfterMinutes,
              escalateToRole: row.escalateToRole,
            },
          ]
        : [];
    });
  }

  /** Closed tasks too: an undo reopens them, and the stored due date must not drift from the schedule. */
  async saveSla(taskKind: TaskKind, change: TaskSlaChange): Promise<void> {
    await this.database.client.workflowTaskSla.upsert({
      where: { taskKind },
      create: { ...change, taskKind },
      update: change,
    });
    const open = await this.database.client.workflowTask.findMany({
      where: { kind: taskKind, ...ON_A_RUNNING_ORDER },
      select: { id: true, createdAt: true },
    });
    for (const task of open) {
      await this.database.client.workflowTask.update({
        where: { id: task.id },
        data: { dueAt: scheduleOf(task.createdAt, change).dueAt },
      });
    }
  }
}
