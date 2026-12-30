import type {
  OrderStatusView,
  OrderWorkflowService,
} from "../order-workflow.service.js";
import { WorkflowOrderStatusReader } from "../workflow-order-status-reader.js";

/** Where the workflow has an order, and where a held one was held. */
export type At = Partial<OrderStatusView> & Pick<OrderStatusView, "status">;

const viewOf = (orderRef: string, at: At): OrderStatusView => {
  const open = at.status !== "Cancelled" && at.status !== "Closed";
  return {
    orderRef,
    navisionStatus: null,
    holds: [],
    resumeTo: null,
    currentStep: null,
    ownerRole: open ? "PRODUCT_MANAGER" : null,
    since: new Date("2026-11-08T02:00:00Z"),
    open,
    ...at,
  };
};

/**
 * Area 2's own reader for another area's unit tests, over a workflow that is
 * only told where each order is. `asked` holds every question it was put.
 */
export function toldStatusReader(
  orders: Readonly<Record<string, At>> = {},
  fails: Error | null = null,
): { readonly reader: WorkflowOrderStatusReader; readonly asked: string[][] } {
  const asked: string[][] = [];
  const workflow = {
    statusOfMany: (nos: readonly string[]) => {
      asked.push([...nos]);
      if (fails) return Promise.reject(fails);
      return Promise.resolve(
        new Map(
          nos.flatMap((no) => {
            const at = orders[no];
            return at ? [[no, viewOf(no, at)] as const] : [];
          }),
        ),
      );
    },
  } as unknown as OrderWorkflowService;
  return { reader: new WorkflowOrderStatusReader(workflow), asked };
}
