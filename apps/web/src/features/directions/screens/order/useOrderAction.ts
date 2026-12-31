import type { WorkflowTask } from "@orderpilot/shared";
import { useWorkflowsMyTasks } from "@/lib/api/generated/endpoints/workflows/workflows";
import { useSessionStore } from "@/stores/session";

/**
 * The one thing this person can do about an order: the open task of theirs
 * that belongs to it. The server is asked for this order's tasks alone, so it
 * is found however many others are waiting. A role with no task on this order
 * has no action here, and the page says so rather than showing a button that
 * does nothing.
 */
export function useOrderAction(orderNo: string): {
  task: WorkflowTask | null;
  /**
   * Whether this person's tasks are here. Not while they are on their way or
   * could not be read, and never for a role that holds none.
   */
  isKnown: boolean;
  /** On their way, and not asked again after a failure: worth a moment's wait. */
  coming: boolean;
  /** Asks for them again, if they could not be read. */
  askAgain: () => void;
} {
  const mayHaveTasks = useSessionStore(
    (state) => state.session?.permissions.includes("tasks.complete") ?? false,
  );
  const tasks = useWorkflowsMyTasks(
    { orderNo, pageSize: 50 },
    { query: { enabled: mayHaveTasks } },
  );
  const mine = tasks.data?.data;
  return {
    task: mine?.find((item) => item.orderNo === orderNo) ?? null,
    isKnown: mine !== undefined,
    coming: tasks.isLoading && tasks.failureCount === 0,
    askAgain: () => {
      if (tasks.isError) void tasks.refetch();
    },
  };
}
