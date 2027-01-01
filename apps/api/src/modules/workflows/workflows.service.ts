import { Inject, Injectable, Optional } from "@nestjs/common";
import {
  orderSourceOf,
  taskSourceOf,
  type DocumentTypeConfig,
  type HandedTask,
  type InboxRole,
  type OpenRule,
  type OrderFlow,
  type OrderSource,
  type UnmaskedOrderFlow,
  type PageMeta,
  type PageQuery,
  type RemindersQuery,
  type Role,
  type SprDetail,
  type TasksQuery,
  type WorkflowReminder,
  type UnmaskedWorkflowTask,
  type WorkflowTask,
} from "@orderpilot/shared";
import { NotFoundError } from "../../common/domain-error.js";
import { ApprovalPolicy } from "./domain/approval-policy.js";
import { toSprView } from "./domain/spr-view.js";
import { toTaskView } from "./domain/task-view.js";
import { DocumentConfigRepository } from "./document-config.repository.js";
import { mockOpenRules } from "./mock/mock-open-rules.js";
import { OrderWorkflowService } from "./order-workflow.service.js";
import { PaymentConfirmationRepository } from "./payment-confirmation.repository.js";
import { PiRecordRepository } from "./pi-record.repository.js";
import { maskFlow } from "./domain/flow-view.js";
import { runningFlowOf } from "./running-flow.js";
import { SprRecordRepository } from "./spr-record.repository.js";
import { SprRoutingService } from "./spr-routing.service.js";
import { StockCheckReader } from "./stock-check-reader.js";
import { WorkflowReadModel } from "./workflow-read-model.js";
import { WorkflowTaskRepository } from "./workflow-task.repository.js";

export interface Page<T> {
  readonly items: T[];
  readonly meta: PageMeta;
}

/** A page of a list that holds samples too, with how many of them match the same filters. */
export interface MixedPage<T> {
  readonly items: T[];
  readonly meta: PageMeta & { readonly samples: number };
}

function paged<T>(all: readonly T[], query: PageQuery): Page<T> {
  const start = (query.page - 1) * query.pageSize;
  return {
    items: all.slice(start, start + query.pageSize),
    meta: { page: query.page, pageSize: query.pageSize, total: all.length },
  };
}

const PRIORITY_RANK = { high: 0, normal: 1, low: 2 } as const;

/** Overdue first, then high priority, then the soonest due. */
function byUrgency(a: UnmaskedWorkflowTask, b: UnmaskedWorkflowTask): number {
  if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;
  const byPriority =
    PRIORITY_RANK[a.priority ?? "normal"] -
    PRIORITY_RANK[b.priority ?? "normal"];
  return byPriority || a.dueAt.localeCompare(b.dueAt);
}

/**
 * The page the request asked for, and how many samples match beside it. A
 * sample is always counted apart, so no screen can take one for work (#703).
 */
function pagedBySource<T>(
  matching: readonly T[],
  sourceOf: (row: T) => OrderSource,
  sort: (a: T, b: T) => number,
  query: PageQuery & { readonly source?: OrderSource | undefined },
): MixedPage<T> {
  const shown = matching.filter(
    (row) => !query.source || sourceOf(row) === query.source,
  );
  const page = paged(shown.sort(sort), query);
  return {
    items: page.items,
    meta: {
      ...page.meta,
      samples: matching.filter((row) => sourceOf(row) === "sample").length,
    },
  };
}

/**
 * The area 2 base. It answers from the read model. The commands on the mock
 * data live in `MockWorkflowActions`, and Azri's stories put the state machine
 * in their place.
 */
@Injectable()
export class WorkflowsService {
  constructor(
    @Inject(WorkflowReadModel) private readonly model: WorkflowReadModel,
    @Inject(ApprovalPolicy) private readonly approvals: ApprovalPolicy,
    @Inject(DocumentConfigRepository)
    private readonly config: DocumentConfigRepository,
    @Inject(SprRecordRepository)
    private readonly sprRecords: SprRecordRepository,
    @Inject(SprRoutingService) private readonly routing: SprRoutingService,
    @Optional()
    @Inject(WorkflowTaskRepository)
    private readonly storedTasks?: WorkflowTaskRepository,
    @Optional()
    @Inject(OrderWorkflowService)
    private readonly orders?: OrderWorkflowService,
    @Optional()
    @Inject(PaymentConfirmationRepository)
    private readonly payments?: PaymentConfirmationRepository,
    @Optional()
    @Inject(PiRecordRepository)
    private readonly pis?: PiRecordRepository,
    @Optional()
    @Inject(StockCheckReader)
    private readonly stockChecks?: StockCheckReader,
  ) {}

  /**
   * A role's tasks, filtered and paged on the server so a long inbox stays
   * quick. `viewer` is the role of the person asking, which decides what of
   * the money they see (#275): it differs from `role` when an inbox is read by
   * someone who oversees it.
   */
  async tasks(
    role: InboxRole,
    query: TasksQuery,
    viewer: Role,
  ): Promise<MixedPage<WorkflowTask>> {
    const open = await this.openTasks(role);
    const matching = open.filter(
      (task) =>
        (query.overdue !== "true" || task.overdue) &&
        (!query.kind || task.kind === query.kind) &&
        (!query.priority || task.priority === query.priority) &&
        (!query.orderNo || task.orderNo === query.orderNo),
    );
    const page = pagedBySource(matching, taskSourceOf, byUrgency, query);
    return {
      ...page,
      items: page.items.map((task) => toTaskView(task, viewer)),
    };
  }

  /**
   * The SPRs handed to this person, whatever their role. Under the approver
   * group (ADR 0056) nothing is handed to anyone: an SPR stays with the whole
   * group until one decides. The route goes once its screen does (#251).
   */
  handedTo(query: PageQuery): Promise<Page<HandedTask>> {
    return Promise.resolve(paged([], query));
  }

  /**
   * The inbox reads from the mock until a story binds a real read model, but a
   * decided SPR is real and must not come back after a restart.
   */
  private async openTasks(role: InboxRole): Promise<UnmaskedWorkflowTask[]> {
    const tasks = await this.model.tasksFor(role);
    const orders = tasks.flatMap((task) =>
      task.kind === "APPROVE_SPR" && task.orderNo ? [task.orderNo] : [],
    );
    const gone = await this.sprsNoLongerWithApprover(orders);
    const sample = tasks.filter(
      (task) =>
        task.kind !== "APPROVE_SPR" || !task.orderNo || !gone.has(task.orderNo),
    );
    return this.withRunningTasks(role, sample);
  }

  /**
   * On an order the state machine runs, its stored task says whether there is
   * still something to do, and a move can open a task the sample data never had,
   * such as the approvers' once an SPR is raised (#251, #290). Those join the list.
   */
  private async withRunningTasks(
    role: InboxRole,
    sample: UnmaskedWorkflowTask[],
  ): Promise<UnmaskedWorkflowTask[]> {
    if (!this.storedTasks) return sample;
    const stored = await this.storedTasks.forRole(role);
    const byId = new Map(stored.map((task) => [task.id, task]));
    const kept = sample.filter((task) => byId.get(task.id)?.open ?? true);
    const now = new Date();
    const opened = await Promise.all(
      stored
        .filter((task) => task.open)
        .map(async (task) =>
          // A task the sample data has is already in the list above.
          (await this.model.taskById(task.id))
            ? null
            : this.model.describe(task, now),
        ),
    );
    return [...kept, ...opened.filter((task) => task !== null)];
  }

  private async sprsNoLongerWithApprover(
    orders: readonly string[],
  ): Promise<ReadonlySet<string>> {
    if (orders.length === 0) return new Set();
    return this.sprRecords.settled(orders);
  }

  async reminders(
    role: InboxRole,
    query: RemindersQuery,
  ): Promise<MixedPage<WorkflowReminder>> {
    const all = await this.model.remindersFor(role);
    // As for the task: nobody should be chased over an SPR that has been dealt with.
    const gone =
      role === "APPROVER"
        ? await this.sprsNoLongerWithApprover(all.map((r) => r.orderNo))
        : new Set<string>();
    return pagedBySource(
      all.filter((r) => !gone.has(r.orderNo)),
      (reminder) => orderSourceOf(reminder.orderNo),
      (a, b) => a.remindAt.localeCompare(b.remindAt),
      query,
    );
  }

  /** True for an order the state machine runs: its status and payments are not mock. */
  async runsOnMachine(orderNo: string): Promise<boolean> {
    return Boolean(await this.orders?.statusOf(orderNo));
  }

  /**
   * An order's flow for the role of the person asking (#275): the payment
   * figures are masked as the Orders page masks an order's amount.
   */
  async flow(orderNo: string, viewer: Role): Promise<OrderFlow> {
    return maskFlow(await this.unmaskedFlow(orderNo), viewer);
  }

  /** On an order the state machine runs, the machine says where it stands and whose move it is. */
  private async unmaskedFlow(orderNo: string): Promise<UnmaskedOrderFlow> {
    const flow = await this.model.flowOf(orderNo);
    if (!flow) throw new NotFoundError(`Order ${orderNo}`);
    const view = await this.orders?.statusOf(orderNo);
    if (!view) return flow;
    const moves = (await this.orders?.movesOf(orderNo)) ?? [];
    const payments = (await this.payments?.forOrder(orderNo)) ?? [];
    const due = (await this.orders?.prepaymentDueOf(orderNo)) ?? null;
    const sent = (await this.pis?.sentOf(orderNo)) ?? null;
    const pi = sent
      ? {
          recordNo: sent.recordNo,
          issue: sent.issue,
          sentAt: sent.sentAt,
          sentBy: sent.sentBy,
          reversals: sent.reversals,
        }
      : null;
    const stockCheck = (await this.stockChecks?.of(orderNo)) ?? null;
    return {
      ...runningFlowOf(flow, view, moves, payments, due, pi),
      stockCheck,
    };
  }

  /**
   * One SPR, as the person asking may see it. `viewer` is their role, which
   * decides what of its cost they see (#382). The figures are masked last, so
   * nothing above reads a masked one.
   */
  async spr(recordNo: string, viewer: unknown): Promise<SprDetail> {
    const record = await this.model.sprByRecordNo(recordNo);
    if (!record)
      throw new NotFoundError(`Stock purchase requisition ${recordNo}`);
    const approver = await this.approvals.approverFor(record.requestedBy.role);
    if (!approver) throw new NotFoundError(`An approver for ${recordNo}`);
    const stored = record.orderNo
      ? await this.sprRecords.findByOrder(record.orderNo)
      : null;
    const group = stored ? await this.routing.groupOf(stored) : undefined;
    const decision = stored ? stored.decision : record.decision;
    // The open task says when the decision is due; a decided SPR has none.
    const task = decision
      ? undefined
      : (await this.openTasks("APPROVER")).find(
          (open) => open.ref?.recordNo === recordNo,
        );
    // A suggestion has no data until the product manager raises it; a rejected
    // SPR goes back to them to correct and raise again.
    const raisable = !stored || stored.decision?.outcome === "rejected";
    const raiseTask =
      raisable && record.orderNo && this.storedTasks
        ? await this.storedTasks.openOf(record.orderNo, "RAISE_SPR")
        : null;
    const stage = decision
      ? ("decided" as const)
      : raiseTask
        ? ("suggested" as const)
        : ("with-approvers" as const);
    return toSprView(
      {
        ...record,
        // Once the workflow runs this SPR, its own record is what is true of it.
        decision,
        stage,
        raiseTaskId: raiseTask?.id ?? null,
        due: task ? { dueAt: task.dueAt, overdue: task.overdue } : null,
        decidable: stored !== null,
        // Nothing passes on under the approver group (ADR 0056).
        passedTo: null,
        ...(group
          ? {
              approverGroup: {
                approvers: group.approvers.map(({ userId, displayName }) => ({
                  userId,
                  displayName,
                })),
                reason: group.reason ?? null,
              },
            }
          : {}),
        approver: { displayName: approver.displayName, setup: approver.setup },
        substituteName: approver.substituteName,
        escalatesToName: approver.escalatesToName,
      },
      viewer,
    );
  }

  documentConfig(): Promise<DocumentTypeConfig[]> {
    return this.config.list();
  }

  /** What Spectra settled on 5 Nov, and the drafts that wait for its answer. */
  openRules(): Promise<OpenRule[]> {
    return Promise.resolve(mockOpenRules());
  }
}
