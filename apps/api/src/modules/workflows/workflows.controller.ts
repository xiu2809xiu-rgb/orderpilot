import {
  Body,
  Controller,
  createParamDecorator,
  type ExecutionContext,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Query,
  Req,
} from "@nestjs/common";
import {
  ApiBody,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from "@nestjs/swagger";
import {
  IDEMPOTENCY_KEY_HEADER,
  IDEMPOTENCY_KEY_PATTERN,
  idempotencyKeySchema,
  inboxParamsSchema,
  noticesQuerySchema,
  taskSlaChangeSchema,
  taskSlaParamsSchema,
  type TaskKind,
  type TaskSlaChange,
  pageQuerySchema,
  orderCancelInputSchema,
  orderParamsSchema,
  paymentConfirmationInputSchema,
  piReissueInputSchema,
  salesApprovalInputSchema,
  stockCheckInputSchema,
  paymentUndoParamsSchema,
  remindersQuerySchema,
  sprDecisionInputSchema,
  sprParamsSchema,
  sprWithdrawInputSchema,
  taskParamsSchema,
  tasksQuerySchema,
  type InboxRole,
  type NoticesQuery,
  type OrderCancelInput,
  type OrderSource,
  type PageQuery,
  type PaymentConfirmationInput,
  type PiReissueInput,
  type SalesApprovalInput,
  type StockCheckInput,
  type RemindersQuery,
  type Role,
  type SprDecisionInput,
  type SprWithdrawInput,
  type TasksQuery,
} from "@orderpilot/shared";
import type { Request } from "express";
import type { AuthContext } from "../../auth/auth-context.js";
import { Auth, RequirePermission } from "../../auth/decorators.js";
import { openApiQuery, openApiSchema } from "../../common/openapi.js";
import { requestIdOf } from "../../common/request-id.js";
import { ZodValidationPipe } from "../../common/zod-validation.pipe.js";
import { InboxScope } from "./domain/inbox-scope.js";
import {
  MockWorkflowActions,
  type ActionInfo,
} from "./mock/mock-workflow-actions.js";
import {
  documentConfigResponseSchema,
  orderCancelResponseSchema,
  openRulesResponseSchema,
  orderFlowResponseSchema,
  paymentResponseSchema,
  paymentUndoResponseSchema,
  piReissueResponseSchema,
  salesApprovalResponseSchema,
  stockCheckResponseSchema,
  reminderListResponseSchema,
  sprDecisionResponseSchema,
  sprDecisionUndoResponseSchema,
  sprMoveResponseSchema,
  sprResponseSchema,
  taskActionResponseSchema,
  handedTaskListResponseSchema,
  noticeListResponseSchema,
  taskSlaListResponseSchema,
  taskSlaResponseSchema,
  taskListResponseSchema,
} from "./workflows.schemas.js";
import { PiIssueService } from "./pi-issue.service.js";
import { SalesApprovalService } from "./sales-approval.service.js";
import { SprApprovalService } from "./spr-approval.service.js";
import { SprFlowService, type SprMoveBy } from "./spr-flow.service.js";
import { ShortStockCancelService } from "./short-stock-cancel.service.js";
import { StockCheckService } from "./stock-check.service.js";
import { TaskSlaService } from "./task-sla.service.js";
import { WorkflowsService, type MixedPage } from "./workflows.service.js";

const MOCK = { mock: true } as const;

/** A list that holds samples too: only one that asked for stored records alone is not mock. */
function bySource<T>(
  page: MixedPage<T>,
  query: { readonly source?: OrderSource | undefined },
) {
  return {
    data: page.items,
    meta: { ...page.meta, mock: query.source !== "stored" },
  };
}

const orderParam = ApiParam({
  name: "orderNo",
  schema: { type: "string", example: "SO-0003" },
});
const recordParam = ApiParam({
  name: "recordNo",
  schema: { type: "string", example: "SPR-20261102-0001" },
});
const roleParam = ApiParam({
  name: "role",
  schema: { type: "string", example: "WAREHOUSE" },
});
const taskParam = ApiParam({
  name: "taskId",
  schema: { type: "string", format: "uuid" },
});
const paymentParam = ApiParam({
  name: "paymentId",
  schema: { type: "string", format: "uuid" },
});
const idempotencyHeader = ApiHeader({
  name: IDEMPOTENCY_KEY_HEADER,
  required: false,
  description:
    "Optional. Send the same key again to retry safely: once the first try has succeeded, a repeat gets its answer and nothing runs again, even after an undo. A copy sent while the first is running waits up to 5 seconds for its answer, then is refused with 409 to try again. A refused or failed command keeps nothing, so a copy or a retry runs it again. Keys are per person. The same key with a different request is refused with 409, and a malformed key with 400.",
  schema: {
    type: "string",
    pattern: IDEMPOTENCY_KEY_PATTERN.source,
    example: "6f1c2a8e-0b7d-4c5e-9a31-2d4f8b6e7c10",
  },
});
/** The command's Idempotency-Key, undefined when there is none. Node lower-cases header names. */
const IdempotencyKey = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): unknown =>
    ctx.switchToHttp().getRequest<Request>().headers[
      IDEMPOTENCY_KEY_HEADER.toLowerCase()
    ],
);
/** A key that is not a key is refused with 400 before the command runs. */
const keyPipe = new ZodValidationPipe(idempotencyKeySchema.optional());

function infoOf(req: Request): ActionInfo {
  return { ip: req.ip ?? null, traceId: requestIdOf(req) };
}

function byOf(auth: AuthContext, req: Request): SprMoveBy {
  return { auth, info: infoOf(req), now: new Date() };
}

/**
 * The area 2 routes: most answer with typed mock data (`meta.mock`). SPR
 * decisions are real: they go through area 4's policy and the state machine.
 * The document configuration is read from its table. The other commands write
 * a real audit event and keep their result in a mock overlay, never in an
 * order's status. Every route names its permission; who holds it
 * is the role-permission matrix (area 4).
 */
@ApiTags("Workflows")
@Controller("workflows")
export class WorkflowsController {
  constructor(
    @Inject(WorkflowsService) private readonly workflows: WorkflowsService,
    @Inject(MockWorkflowActions) private readonly actions: MockWorkflowActions,
    @Inject(SprApprovalService) private readonly sprs: SprApprovalService,
    @Inject(SprFlowService) private readonly sprFlow: SprFlowService,
    @Inject(TaskSlaService) private readonly slas: TaskSlaService,
    @Inject(PiIssueService) private readonly pis: PiIssueService,
    @Inject(SalesApprovalService)
    private readonly sales: SalesApprovalService,
    @Inject(StockCheckService)
    private readonly stockChecks: StockCheckService,
    @Inject(ShortStockCancelService)
    private readonly cancels: ShortStockCancelService,
  ) {}

  @Get("tasks")
  @RequirePermission("workflows.read")
  @ApiOperation({
    summary:
      "The caller's own task inbox: the tasks of stored orders and of the samples, or one of the two (source)",
  })
  @openApiQuery(tasksQuerySchema)
  @ApiOkResponse({ schema: openApiSchema(taskListResponseSchema) })
  async myTasks(
    @Auth() auth: AuthContext,
    @Query(new ZodValidationPipe(tasksQuerySchema)) query: TasksQuery,
  ) {
    return this.tasksOf(InboxScope.own(auth.user.role), query, auth.user.role);
  }

  @Get("tasks/handed-to-me")
  @RequirePermission("workflows.read")
  @ApiOperation({
    summary:
      "The SPRs handed to the caller. Empty under the approver group (ADR 0056), where an SPR stays with all the approvers; the route goes with its screen (#251)",
  })
  @openApiQuery(pageQuerySchema)
  @ApiOkResponse({ schema: openApiSchema(handedTaskListResponseSchema) })
  async handedToMe(
    @Query(new ZodValidationPipe(pageQuerySchema)) query: PageQuery,
  ) {
    const page = await this.workflows.handedTo(query);
    return { data: page.items, meta: { ...page.meta, ...MOCK } };
  }

  @Post("tasks/:taskId/complete")
  @HttpCode(200)
  @RequirePermission("tasks.complete")
  @taskParam
  @ApiOperation({
    summary:
      "Mark a task in the caller's own inbox as done. Kept in the mock overlay, audited",
  })
  @ApiOkResponse({ schema: openApiSchema(taskActionResponseSchema) })
  async completeTask(
    @Param(new ZodValidationPipe(taskParamsSchema)) params: { taskId: string },
    @Auth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return {
      data: await this.actions.completeTask(params.taskId, auth, infoOf(req)),
      meta: MOCK,
    };
  }

  @Post("tasks/:taskId/undo")
  @HttpCode(200)
  @RequirePermission("tasks.complete")
  @taskParam
  @ApiOperation({ summary: "Undo a completed task. Audited" })
  @ApiOkResponse({ schema: openApiSchema(taskActionResponseSchema) })
  async undoTask(
    @Param(new ZodValidationPipe(taskParamsSchema)) params: { taskId: string },
    @Auth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return {
      data: await this.actions.undoTask(params.taskId, auth, infoOf(req)),
      meta: MOCK,
    };
  }

  @Get("inboxes/:role/tasks")
  @RequirePermission("workflows.inboxes.any")
  @roleParam
  @ApiOperation({
    summary:
      "Any role's task inbox, for roles that oversee: the tasks of stored orders and of the samples, or one of the two (source)",
  })
  @openApiQuery(tasksQuerySchema)
  @ApiOkResponse({ schema: openApiSchema(taskListResponseSchema) })
  async inboxTasks(
    @Param(new ZodValidationPipe(inboxParamsSchema))
    params: { role: InboxRole },
    @Query(new ZodValidationPipe(tasksQuerySchema)) query: TasksQuery,
    @Auth() auth: AuthContext,
  ) {
    // Masked for the person reading, not for the role whose inbox it is (#275).
    return this.tasksOf(params.role, query, auth.user.role);
  }

  @Get("reminders")
  @RequirePermission("workflows.read")
  @ApiOperation({
    summary:
      "The caller's own reminders: those of stored orders and of the samples, or one of the two (source). None is on a stored order yet",
  })
  @openApiQuery(remindersQuerySchema)
  @ApiOkResponse({ schema: openApiSchema(reminderListResponseSchema) })
  async myReminders(
    @Auth() auth: AuthContext,
    @Query(new ZodValidationPipe(remindersQuerySchema)) query: RemindersQuery,
  ) {
    return this.remindersOf(InboxScope.own(auth.user.role), query);
  }

  @Get("reminders/for-me")
  @RequirePermission("workflows.read")
  @ApiOperation({
    summary:
      "The reminders and escalations that have gone out to the caller or their role, on tasks still open: those about stored orders and about the samples, or one of the two (source)",
  })
  @openApiQuery(noticesQuerySchema)
  @ApiOkResponse({ schema: openApiSchema(noticeListResponseSchema) })
  async noticesForMe(
    @Auth() auth: AuthContext,
    @Query(new ZodValidationPipe(noticesQuerySchema)) query: NoticesQuery,
  ) {
    return bySource(await this.slas.noticesFor(auth, query), query);
  }

  @Get("sla-settings")
  @RequirePermission("settings.manage")
  @ApiOperation({
    summary: "When each kind of task is due, and who it escalates to",
  })
  @ApiOkResponse({ schema: openApiSchema(taskSlaListResponseSchema) })
  async slaSettings() {
    return { data: await this.slas.list() };
  }

  @Put("sla-settings/:taskKind")
  @RequirePermission("settings.manage")
  @ApiParam({ name: "taskKind", type: String })
  @ApiBody({ schema: openApiSchema(taskSlaChangeSchema) })
  @ApiOperation({ summary: "Change when a kind of task is due. Audited" })
  @ApiOkResponse({ schema: openApiSchema(taskSlaResponseSchema) })
  async changeSla(
    @Param(new ZodValidationPipe(taskSlaParamsSchema))
    params: { taskKind: TaskKind },
    @Body(new ZodValidationPipe(taskSlaChangeSchema)) body: TaskSlaChange,
    @Auth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return {
      data: await this.slas.change(params.taskKind, body, auth, infoOf(req)),
    };
  }

  @Get("inboxes/:role/reminders")
  @RequirePermission("workflows.inboxes.any")
  @roleParam
  @ApiOperation({
    summary:
      "Any role's reminders, for roles that oversee: those of stored orders and of the samples, or one of the two (source)",
  })
  @openApiQuery(remindersQuerySchema)
  @ApiOkResponse({ schema: openApiSchema(reminderListResponseSchema) })
  async inboxReminders(
    @Param(new ZodValidationPipe(inboxParamsSchema))
    params: { role: InboxRole },
    @Query(new ZodValidationPipe(remindersQuerySchema)) query: RemindersQuery,
  ) {
    return this.remindersOf(params.role, query);
  }

  @Get("orders/:orderNo/flow")
  @RequirePermission("workflows.read")
  @orderParam
  @ApiOperation({
    summary:
      "An order's steps and timeline. On an order the state machine runs, its status and payments are real (meta.mock false); a sample's are mock",
  })
  @ApiOkResponse({ schema: openApiSchema(orderFlowResponseSchema) })
  async orderFlow(
    @Param(new ZodValidationPipe(orderParamsSchema))
    params: {
      orderNo: string;
    },
    @Auth() auth: AuthContext,
  ) {
    const data = await this.workflows.flow(params.orderNo, auth.user.role);
    return {
      data,
      meta: { mock: !(await this.workflows.runsOnMachine(params.orderNo)) },
    };
  }

  @Post("orders/:orderNo/payments")
  @HttpCode(200)
  @RequirePermission("payments.confirm")
  @orderParam
  @ApiOperation({
    summary:
      "Confirm a payment, with its type. Audited. On an order the state machine runs it is stored, and once the prepayment is covered the order moves to the warehouse; on a sample it is kept in the mock overlay",
  })
  @ApiBody({ schema: openApiSchema(paymentConfirmationInputSchema) })
  @ApiOkResponse({ schema: openApiSchema(paymentResponseSchema) })
  async confirmPayment(
    @Param(new ZodValidationPipe(orderParamsSchema))
    params: { orderNo: string },
    @Body(new ZodValidationPipe(paymentConfirmationInputSchema))
    body: PaymentConfirmationInput,
    @Auth() auth: AuthContext,
    @Req() req: Request,
  ) {
    await this.workflows.flow(params.orderNo, auth.user.role);
    return {
      data: await this.actions.confirmPayment(
        params.orderNo,
        body,
        auth,
        infoOf(req),
      ),
      meta: MOCK,
    };
  }

  @Post("orders/:orderNo/payments/:paymentId/undo")
  @HttpCode(200)
  @RequirePermission("payments.confirm")
  @orderParam
  @paymentParam
  @ApiOperation({ summary: "Undo a payment confirmation. Audited" })
  @ApiOkResponse({ schema: openApiSchema(paymentUndoResponseSchema) })
  async undoPayment(
    @Param(new ZodValidationPipe(paymentUndoParamsSchema))
    params: { orderNo: string; paymentId: string },
    @Auth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return {
      data: await this.actions.undoPayment(
        params.orderNo,
        params.paymentId,
        auth,
        infoOf(req),
      ),
      meta: MOCK,
    };
  }

  @Post("orders/:orderNo/pi/reissue")
  @HttpCode(200)
  @RequirePermission("orders.edit")
  @orderParam
  @ApiOperation({
    summary:
      "Reverse the PI that went out and issue it again, with a reason (#251). Only while the order waits for a payment none has been confirmed against. Audited",
  })
  @ApiBody({ schema: openApiSchema(piReissueInputSchema) })
  @ApiOkResponse({ schema: openApiSchema(piReissueResponseSchema) })
  async reissuePi(
    @Param(new ZodValidationPipe(orderParamsSchema))
    params: { orderNo: string },
    @Body(new ZodValidationPipe(piReissueInputSchema)) body: PiReissueInput,
    @Auth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return {
      data: await this.pis.reissue(
        params.orderNo,
        body.reason,
        auth,
        infoOf(req),
      ),
    };
  }

  @Post("orders/:orderNo/stock-check")
  @HttpCode(200)
  @RequirePermission("tasks.complete")
  @orderParam
  @ApiOperation({
    summary:
      "The product manager's stock check on an order the state machine runs (#251, point 4). Covered opens Support's PI; short holds the order for the customer's revised PO, or opens the suggested SPR of a sample. Audited",
  })
  @ApiBody({ schema: openApiSchema(stockCheckInputSchema) })
  @ApiOkResponse({ schema: openApiSchema(stockCheckResponseSchema) })
  async checkStock(
    @Param(new ZodValidationPipe(orderParamsSchema))
    params: { orderNo: string },
    @Body(new ZodValidationPipe(stockCheckInputSchema)) body: StockCheckInput,
    @Auth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return {
      data: await this.stockChecks.check(
        params.orderNo,
        body.stockCoversOrder,
        auth,
        infoOf(req),
      ),
    };
  }

  @Post("orders/:orderNo/stock-check/undo")
  @HttpCode(200)
  @RequirePermission("tasks.complete")
  @orderParam
  @ApiOperation({
    summary:
      "Take the product manager's stock check back while nothing has followed it, with the hold it raised. Audited",
  })
  @ApiOkResponse({ schema: openApiSchema(stockCheckResponseSchema) })
  async undoStockCheck(
    @Param(new ZodValidationPipe(orderParamsSchema))
    params: { orderNo: string },
    @Auth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return {
      data: await this.stockChecks.undo(params.orderNo, auth, infoOf(req)),
    };
  }

  @Post("orders/:orderNo/cancel")
  @HttpCode(200)
  @RequirePermission("tasks.complete")
  @orderParam
  @ApiOperation({
    summary:
      "Support cancels an order held for short stock alone, with a reason, when the customer will not revise the PO (#251, point 5). Any other order is refused. Cannot be undone here. Audited",
  })
  @ApiBody({ schema: openApiSchema(orderCancelInputSchema) })
  @ApiOkResponse({ schema: openApiSchema(orderCancelResponseSchema) })
  async cancelShortOrder(
    @Param(new ZodValidationPipe(orderParamsSchema))
    params: { orderNo: string },
    @Body(new ZodValidationPipe(orderCancelInputSchema)) body: OrderCancelInput,
    @Auth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return {
      data: await this.cancels.cancel(
        params.orderNo,
        body.reason,
        auth,
        infoOf(req),
      ),
    };
  }

  @Post("orders/:orderNo/sales-approval")
  @HttpCode(200)
  @RequirePermission("approvals.decide")
  @orderParam
  @ApiOperation({
    summary:
      "Approve a sales order before its PI, while SALES_APPROVAL is on (#251, off by default). Area 4's policy says who may; never the person who raised it. Audited",
  })
  @ApiBody({ schema: openApiSchema(salesApprovalInputSchema) })
  @ApiOkResponse({ schema: openApiSchema(salesApprovalResponseSchema) })
  async approveSale(
    @Param(new ZodValidationPipe(orderParamsSchema))
    params: { orderNo: string },
    @Body(new ZodValidationPipe(salesApprovalInputSchema))
    body: SalesApprovalInput,
    @Auth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return {
      data: await this.sales.approve(
        params.orderNo,
        body.comment,
        auth,
        infoOf(req),
      ),
    };
  }

  @Post("orders/:orderNo/sales-approval/undo")
  @HttpCode(200)
  @RequirePermission("approvals.decide")
  @orderParam
  @ApiOperation({
    summary: "Undo a sales approval; only its approver may. Audited",
  })
  @ApiOkResponse({ schema: openApiSchema(salesApprovalResponseSchema) })
  async undoSaleApproval(
    @Param(new ZodValidationPipe(orderParamsSchema))
    params: { orderNo: string },
    @Auth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return {
      data: await this.sales.undo(params.orderNo, auth, infoOf(req)),
    };
  }

  @Get("sprs/:recordNo")
  @RequirePermission("spr.read")
  // Masked for the role of the person asking (#382), so a copy kept for one
  // person must never be shown to another.
  @Header("Cache-Control", "no-store")
  @recordParam
  @ApiOperation({
    summary:
      "A stock purchase requisition, with its suggested fields, its unit cost and amount masked for the role asking (mock data)",
  })
  @ApiOkResponse({ schema: openApiSchema(sprResponseSchema) })
  async spr(
    @Param(new ZodValidationPipe(sprParamsSchema)) params: { recordNo: string },
    @Auth() auth: AuthContext,
  ) {
    return {
      data: await this.workflows.spr(params.recordNo, auth.user.role),
      meta: MOCK,
    };
  }

  @Post("sprs/:recordNo/approve")
  @HttpCode(200)
  @RequirePermission("approvals.decide")
  @recordParam
  @idempotencyHeader
  @ApiOperation({
    summary:
      "Approve a stock purchase requisition, with a comment. Above the approver's limit it goes on up the chain instead. Audited",
  })
  @ApiBody({ schema: openApiSchema(sprDecisionInputSchema) })
  @ApiOkResponse({ schema: openApiSchema(sprDecisionResponseSchema) })
  async approve(
    @Param(new ZodValidationPipe(sprParamsSchema)) params: { recordNo: string },
    @Body(new ZodValidationPipe(sprDecisionInputSchema))
    body: SprDecisionInput,
    @IdempotencyKey(keyPipe) key: string | undefined,
    @Auth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return {
      data: await this.sprs.decide(
        params.recordNo,
        "approved",
        body.comment,
        auth,
        infoOf(req),
        { key },
      ),
    };
  }

  @Post("sprs/:recordNo/reject")
  @HttpCode(200)
  @RequirePermission("approvals.decide")
  @recordParam
  @idempotencyHeader
  @ApiOperation({
    summary:
      "Reject a stock purchase requisition, with a comment. Above the approver's limit it goes on up the chain instead. Audited",
  })
  @ApiBody({ schema: openApiSchema(sprDecisionInputSchema) })
  @ApiOkResponse({ schema: openApiSchema(sprDecisionResponseSchema) })
  async reject(
    @Param(new ZodValidationPipe(sprParamsSchema)) params: { recordNo: string },
    @Body(new ZodValidationPipe(sprDecisionInputSchema))
    body: SprDecisionInput,
    @IdempotencyKey(keyPipe) key: string | undefined,
    @Auth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return {
      data: await this.sprs.decide(
        params.recordNo,
        "rejected",
        body.comment,
        auth,
        infoOf(req),
        { key },
      ),
    };
  }

  @Post("sprs/:recordNo/undo")
  @HttpCode(200)
  @RequirePermission("approvals.decide")
  @recordParam
  @idempotencyHeader
  @ApiOperation({ summary: "Undo a decision on a request. Audited" })
  @ApiOkResponse({ schema: openApiSchema(sprDecisionUndoResponseSchema) })
  async undoDecision(
    @Param(new ZodValidationPipe(sprParamsSchema)) params: { recordNo: string },
    @IdempotencyKey(keyPipe) key: string | undefined,
    @Auth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return {
      data: await this.sprs.undo(params.recordNo, auth, infoOf(req), { key }),
    };
  }

  @Post("sprs/:recordNo/route")
  @HttpCode(200)
  @RequirePermission("spr.route")
  @recordParam
  @ApiOperation({
    summary:
      "The coordinator sends an SPR raised from stock to the approvers (#251, point 1). Whoever does never decides it. A sample's is not found here. Audited",
  })
  @ApiOkResponse({ schema: openApiSchema(sprMoveResponseSchema) })
  async routeSpr(
    @Param(new ZodValidationPipe(sprParamsSchema)) params: { recordNo: string },
    @Auth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return {
      data: await this.sprFlow.route(params.recordNo, byOf(auth, req)),
    };
  }

  @Post("sprs/:recordNo/hand-back")
  @HttpCode(200)
  @RequirePermission("spr.route")
  @recordParam
  @ApiOperation({
    summary:
      "The coordinator hands an approved SPR back to the product manager, for its vendor PO. Its decision can no longer be undone after this. Audited",
  })
  @ApiOkResponse({ schema: openApiSchema(sprMoveResponseSchema) })
  async handBackSpr(
    @Param(new ZodValidationPipe(sprParamsSchema)) params: { recordNo: string },
    @Auth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return {
      data: await this.sprFlow.handBack(params.recordNo, byOf(auth, req)),
    };
  }

  @Post("sprs/:recordNo/withdraw")
  @HttpCode(200)
  // What a sample's raise is taken back with. Only whoever raised it may.
  @RequirePermission("tasks.complete")
  @recordParam
  @ApiOperation({
    summary:
      "Whoever raised an SPR from stock takes it back, with a reason, up to its approval. Cannot be undone. Audited",
  })
  @ApiBody({ schema: openApiSchema(sprWithdrawInputSchema) })
  @ApiOkResponse({ schema: openApiSchema(sprMoveResponseSchema) })
  async withdrawSpr(
    @Param(new ZodValidationPipe(sprParamsSchema)) params: { recordNo: string },
    @Body(new ZodValidationPipe(sprWithdrawInputSchema))
    body: SprWithdrawInput,
    @Auth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return {
      data: await this.sprFlow.withdraw(
        params.recordNo,
        body.reason,
        byOf(auth, req),
      ),
    };
  }

  @Get("document-config")
  @RequirePermission("workflows.read")
  @ApiOperation({
    summary: "Field settings and defaults for each document type",
  })
  @ApiOkResponse({ schema: openApiSchema(documentConfigResponseSchema) })
  async documentConfig() {
    return { data: await this.workflows.documentConfig() };
  }

  @Get("open-rules")
  @RequirePermission("settings.manage")
  @ApiOperation({
    summary:
      "The business rules waiting for Spectra to confirm, with their draft values",
  })
  @ApiOkResponse({ schema: openApiSchema(openRulesResponseSchema) })
  async openRules() {
    return { data: await this.workflows.openRules(), meta: MOCK };
  }

  private async tasksOf(role: InboxRole, query: TasksQuery, viewer: Role) {
    const page = await this.workflows.tasks(role, query, viewer);
    return bySource(page, query);
  }

  private async remindersOf(role: InboxRole, query: RemindersQuery) {
    return bySource(await this.workflows.reminders(role, query), query);
  }
}
