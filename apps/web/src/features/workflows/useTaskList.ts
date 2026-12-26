import type { InboxRole, OrderSource, TaskKind } from "@orderpilot/shared";
import {
  useWorkflowsInboxTasks,
  useWorkflowsMyTasks,
} from "@/lib/api/generated/endpoints/workflows/workflows";
import { useCountInStep } from "@/lib/useCountInStep";
import { KEEP_FRESH } from "@/lib/useListCount";
import { storedTasksApi } from "./storedTasks";

/** The most tasks one list of the page draws. A longer one says so under its last row. */
const SHOWN = 100;

interface InboxView {
  readonly role: InboxRole | undefined;
  /** True for another role's inbox, which has a route of its own. */
  readonly other: boolean;
  readonly overdue: boolean;
  readonly kind: TaskKind | undefined;
}

function useTasksOf(view: InboxView, source: OrderSource, enabled: boolean) {
  const { role, other, overdue, kind } = view;
  const params = {
    ...(overdue ? { overdue: "true" as const } : {}),
    ...(kind ? { kind } : {}),
    source,
    pageSize: SHOWN,
  };
  const mine = useWorkflowsMyTasks(params, {
    query: { ...KEEP_FRESH, enabled: enabled && !other && role !== undefined },
  });
  const theirs = useWorkflowsInboxTasks(role ?? "SUPPORT", params, {
    query: { ...KEEP_FRESH, enabled: enabled && other },
  });
  return other ? theirs : mine;
}

/**
 * The inbox in view as two lists: the tasks of stored orders, which are the
 * work and the number in the menu, and the samples', asked for only when there
 * are any. Two requests, so that no number of samples can push a real task off
 * the page.
 */
export function useTaskLists(view: InboxView) {
  const stored = useTasksOf(view, "stored", true);
  const samples = useTasksOf(
    view,
    "sample",
    (stored.data?.meta.samples ?? 0) > 0,
  );
  const { role, other, overdue, kind } = view;
  useCountInStep(
    storedTasksApi({ ...(other ? { role } : {}), overdue, kind }),
    {
      count: stored.data?.meta,
      updatedAt: stored.dataUpdatedAt,
      refetch: stored.refetch,
    },
  );
  return { stored, samples };
}
