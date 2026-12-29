import type { WorkflowTask } from "@orderpilot/shared";
import { useMemo } from "react";
import { storedTasksApi } from "@/features/workflows/storedTasks";
import { useWorkflowsMyTasks } from "@/lib/api/generated/endpoints/workflows/workflows";
import { useCountInStep } from "@/lib/useCountInStep";
import { useFirstWait } from "@/lib/useFirstWait";
import { KEEP_FRESH } from "@/lib/useListCount";

/** Most tasks of one source the home screen reads at once: more than any role has open in the data set. */
const LOADED = 50;

// One array for "no tasks yet", so a screen that waits keeps its identity.
const NONE: readonly WorkflowTask[] = [];

/**
 * Earliest due time first, so the longest overdue comes first, which is an
 * order a person can see a reason for on every row. The tasks API sorts overdue
 * first and then by a priority that no page shows, so a task due in a week
 * would stand above one due in three hours. Ties keep the API's order. A due
 * time that cannot be read sorts last: a NaN in a comparison would fall back to
 * the API's order against some tasks and not others, and the sort would be
 * undefined.
 */
export function byDueTime(tasks: readonly WorkflowTask[]): WorkflowTask[] {
  return tasks
    .map((task, index) => {
      const due = Date.parse(task.dueAt);
      return {
        task,
        index,
        due: Number.isNaN(due) ? Number.POSITIVE_INFINITY : due,
      };
    })
    .sort((a, b) => a.due - b.due || a.index - b.index)
    .map(({ task }) => task);
}

/**
 * The person's open tasks: those of stored orders, which are the work, and
 * after them the samples', each earliest due first. The timeline and the focus
 * that follows a finished task read this one order, so a sample is never put
 * above work. The two are asked for apart, so that no number of
 * samples can crowd a real task out of the answer. The work follows what other
 * people do, and the number in the menu with it.
 */
export function useHomeTasks(enabled: boolean) {
  const work = useWorkflowsMyTasks(
    { source: "stored", pageSize: LOADED },
    { query: { ...KEEP_FRESH, enabled } },
  );
  const made = useWorkflowsMyTasks(
    { source: "sample", pageSize: LOADED },
    { query: { enabled } },
  );
  useCountInStep(storedTasksApi(), {
    count: work.data?.meta,
    updatedAt: work.dataUpdatedAt,
    refetch: work.refetch,
  });
  // Without the samples the page still shows the work, and asking for them
  // again must not take the work away.
  const samplesComing = useFirstWait(made.isPending);
  const stored = work.data?.data ?? NONE;
  const samples = made.data?.data ?? NONE;
  // Memoised on the answers: the array keeps its identity between renders.
  const tasks = useMemo(
    () => [...byDueTime(stored), ...byDueTime(samples)],
    [stored, samples],
  );
  return {
    list: {
      // Nothing was asked for a session that may not do tasks: nothing to wait for.
      isPending: enabled && (work.isPending || samplesComing),
      isError: work.isError,
      error: work.error,
      refetch: () => {
        void work.refetch();
        void made.refetch();
      },
    },
    tasks,
    /** The tasks of stored orders, over the whole list: the number in the menu. */
    total: work.data?.meta.total ?? 0,
    samples: work.data?.meta.samples ?? 0,
  };
}
