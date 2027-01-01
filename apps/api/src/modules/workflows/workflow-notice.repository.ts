import { Inject, Injectable } from "@nestjs/common";
import type {
  NoticeKind,
  PageQuery,
  Role,
  TaskKind,
  WorkflowNotice,
} from "@orderpilot/shared";
import { Database } from "../../database/database.js";
import type { TaskFlow } from "./workflow-task.repository.js";

/** What a notice needs from its task to be shown. */
export interface NoticeTask {
  readonly id: string;
  readonly flow: TaskFlow;
  readonly kind: TaskKind;
  readonly dueAt: Date;
}

export interface NewNotice {
  /** The same key means the same notice: a retried or doubled job finds it there. */
  readonly key: string;
  readonly kind: NoticeKind;
  readonly taskId: string;
  readonly instanceId: string;
  readonly orderRef: string;
  readonly recipientRole: Role;
  readonly recipientUserId: string | null;
  readonly message: string;
  readonly sentAt: Date;
}

/** Who is asking what went out to them. */
export interface NoticeReader {
  readonly id: string;
  readonly role: Role;
}

/** Seeded samples have no key, so what the seed made up stays out of this. */
function sentTo(person: NoticeReader, openTasks: readonly NoticeTask[]) {
  return {
    dedupeKey: { not: null },
    sentAt: { not: null },
    taskId: { in: openTasks.map((task) => task.id) },
    OR: [
      { recipientUserId: person.id },
      { recipientUserId: null, recipientRole: person.role },
    ],
  };
}

/** What a notice names: its order, or the SPR when it has a flow of its own. */
function aboutOf(
  flow: TaskFlow,
  number: string,
): Pick<WorkflowNotice, "orderNo" | "ref"> {
  return flow === "spr"
    ? { orderNo: null, ref: { recordNo: number, navisionNo: null } }
    : { orderNo: number, ref: null };
}

/** The notices the sweep has really sent. */
@Injectable()
export class WorkflowNoticeRepository {
  constructor(@Inject(Database) private readonly database: Database) {}

  /** False when this notice has already gone, so the caller does nothing more. */
  async sendOnce(notice: NewNotice): Promise<boolean> {
    const { count } =
      await this.database.client.workflowNotification.createMany({
        data: [
          {
            dedupeKey: notice.key,
            kind: notice.kind,
            taskId: notice.taskId,
            instanceId: notice.instanceId,
            orderRef: notice.orderRef,
            recipientRole: notice.recipientRole,
            recipientUserId: notice.recipientUserId,
            message: notice.message,
            scheduledFor: notice.sentAt,
            sentAt: notice.sentAt,
          },
        ],
        skipDuplicates: true,
      });
    return count === 1;
  }

  /** What has gone to this person, or to their role with nobody named, on tasks still open. */
  async forPerson(
    person: NoticeReader,
    openTasks: readonly NoticeTask[],
    query: PageQuery,
  ): Promise<{ items: WorkflowNotice[]; total: number }> {
    const where = sentTo(person, openTasks);
    const [rows, total] = await Promise.all([
      this.database.client.workflowNotification.findMany({
        where,
        orderBy: { scheduledFor: "desc" },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.database.client.workflowNotification.count({ where }),
    ]);
    const byId = new Map(openTasks.map((task) => [task.id, task]));
    return {
      items: rows.flatMap((row) => {
        const task = byId.get(row.taskId ?? "");
        return task && row.orderRef && row.sentAt && row.kind !== "INFO"
          ? [
              {
                id: row.id,
                kind: row.kind,
                taskKind: task.kind,
                ...aboutOf(task.flow, row.orderRef),
                dueAt: task.dueAt.toISOString(),
                sentAt: row.sentAt.toISOString(),
              },
            ]
          : [];
      }),
      total,
    };
  }

  /** How many of the same notices there are on these tasks. */
  countForPerson(
    person: NoticeReader,
    openTasks: readonly NoticeTask[],
  ): Promise<number> {
    return this.database.client.workflowNotification.count({
      where: sentTo(person, openTasks),
    });
  }
}
