import {
  dataEnvelope,
  documentTypeConfigSchema,
  mockEnvelope,
  mockPageEnvelope,
  openRuleSchema,
  orderCancelResultSchema,
  orderFlowSchema,
  paymentResultSchema,
  paymentUndoResultSchema,
  piReissueResultSchema,
  salesApprovalResultSchema,
  stockCheckResultSchema,
  sprDecisionResultSchema,
  sprDecisionUndoResultSchema,
  sprDetailSchema,
  sprMoveResultSchema,
  taskActionResultSchema,
  workflowReminderSchema,
  handedTaskSchema,
  mixedPageEnvelope,
  taskSlaSchema,
  workflowNoticeSchema,
  workflowTaskSchema,
} from "@orderpilot/shared";
import { z } from "zod";

// The response shapes of the area 2 routes, written once so the controller and
// the OpenAPI file (and so the generated web hooks) cannot drift apart.
// A task's money is masked for the person asking (#275), so the routes send views.
export const taskListResponseSchema = mixedPageEnvelope(workflowTaskSchema);
export const noticeListResponseSchema = mixedPageEnvelope(workflowNoticeSchema);
export const taskSlaListResponseSchema = dataEnvelope(z.array(taskSlaSchema));
export const taskSlaResponseSchema = dataEnvelope(taskSlaSchema);
export const handedTaskListResponseSchema = mockPageEnvelope(handedTaskSchema);
export const reminderListResponseSchema = mixedPageEnvelope(
  workflowReminderSchema,
);
/** A running order's flow is real, so `mock` is false for it, and true for a sample. */
export const orderFlowResponseSchema = z.object({
  data: orderFlowSchema,
  meta: z.object({ mock: z.boolean() }),
});
export const sprResponseSchema = mockEnvelope(sprDetailSchema);
export const sprDecisionResponseSchema = dataEnvelope(sprDecisionResultSchema);
export const sprMoveResponseSchema = dataEnvelope(sprMoveResultSchema);
export const paymentResponseSchema = mockEnvelope(paymentResultSchema);
export const paymentUndoResponseSchema = mockEnvelope(paymentUndoResultSchema);
export const piReissueResponseSchema = dataEnvelope(piReissueResultSchema);
export const stockCheckResponseSchema = dataEnvelope(stockCheckResultSchema);
export const orderCancelResponseSchema = dataEnvelope(orderCancelResultSchema);
export const salesApprovalResponseSchema = dataEnvelope(
  salesApprovalResultSchema,
);
export const sprDecisionUndoResponseSchema = dataEnvelope(
  sprDecisionUndoResultSchema,
);
export const taskActionResponseSchema = mockEnvelope(taskActionResultSchema);
export const openRulesResponseSchema = mockEnvelope(z.array(openRuleSchema));
/** Configuration is real data from the database, so it carries no `meta.mock`. */
export const documentConfigResponseSchema = dataEnvelope(
  z.array(documentTypeConfigSchema),
);
