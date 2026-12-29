import { Inject, Injectable } from "@nestjs/common";
import {
  orderSourceOf,
  type NoticesQuery,
  type OrderSource,
  type TaskKind,
  type TaskSla,
  type TaskSlaChange,
  type WorkflowNotice,
} from "@orderpilot/shared";
import { AuditService } from "../../audit/audit.service.js";
import type { AuthContext } from "../../auth/auth-context.js";
import { RolePermissionRepository } from "../../auth/role-permission.repository.js";
import { ConflictError } from "../../common/domain-error.js";
import { Database } from "../../database/database.js";
import type { RequestInfo } from "../governance/authorisation.service.js";
import type { MixedPage } from "./workflows.service.js";
import { WorkflowNoticeRepository } from "./workflow-notice.repository.js";
import { WorkflowTaskRepository } from "./workflow-task.repository.js";

/** The settings the sweep reads, and what it has sent to a person. */
@Injectable()
export class TaskSlaService {
  constructor(
    @Inject(WorkflowTaskRepository)
    private readonly tasks: WorkflowTaskRepository,
    @Inject(WorkflowNoticeRepository)
    private readonly notices: WorkflowNoticeRepository,
    @Inject(Database) private readonly database: Database,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(RolePermissionRepository)
    private readonly matrix: RolePermissionRepository,
  ) {}

  list(): Promise<TaskSla[]> {
    return this.tasks.slas();
  }

  async change(
    taskKind: TaskKind,
    change: TaskSlaChange,
    auth: AuthContext,
    info: RequestInfo,
  ): Promise<TaskSla> {
    // An escalation to a role that cannot see tasks would reach nobody.
    if (!(await this.matrix.has(change.escalateToRole, "workflows.read"))) {
      throw new ConflictError(
        "That role cannot see tasks, so an escalation to it would reach nobody.",
      );
    }
    const before = (await this.tasks.slas()).find(
      (sla) => sla.taskKind === taskKind,
    );
    await this.database.transaction(async () => {
      await this.tasks.saveSla(taskKind, change);
      await this.audit.record({
        actor: { kind: "user", userId: auth.user.id, role: auth.user.role },
        action: "workflows.sla.changed",
        entityType: "WorkflowTaskSla",
        entityId: taskKind,
        summary: `${auth.user.displayName} changed the timing of ${taskKind} tasks`,
        changes: { before: before ?? null, after: change },
        ip: info.ip,
        traceId: info.traceId,
      });
    });
    return { ...change, taskKind };
  }

  /**
   * What has gone out to this person or their role, on tasks still open. The
   * machine runs some of the demo's samples too, and the sweep really reminds
   * people of those, so what went out about samples is counted apart: a notice
   * is as real as the order it is about (#703).
   */
  async noticesFor(
    auth: AuthContext,
    query: NoticesQuery,
  ): Promise<MixedPage<WorkflowNotice>> {
    const open = await this.tasks.open();
    const about = (source: OrderSource) =>
      open.filter((task) => orderSourceOf(task.orderRef) === source);
    const [{ items, total }, samples] = await Promise.all([
      this.notices.forPerson(
        auth.user,
        query.source ? about(query.source) : open,
        query,
      ),
      this.notices.countForPerson(auth.user, about("sample")),
    ]);
    return {
      items,
      meta: { page: query.page, pageSize: query.pageSize, total, samples },
    };
  }
}
