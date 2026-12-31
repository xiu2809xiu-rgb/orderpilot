import type { WorkflowTask } from "@orderpilot/shared";
import { useQueryClient } from "@tanstack/react-query";
import { workflowsCompleteTask } from "@/lib/api/generated/endpoints/workflows/workflows";
import { recordFinishedTask } from "@/lib/done-today";

/**
 * A request for a revised PO that was sent is what Support's task asked for, so
 * the task is finished with it. Null while the person has no such task. The
 * message has left by then, whatever comes of this, so a failure here is never
 * the send's: the answer says no, the task stays open, and the message's card
 * says how to finish it.
 */
export function useFinishAsked(
  task: WorkflowTask | null,
): (() => Promise<boolean>) | null {
  const client = useQueryClient();
  if (task?.kind !== "REQUEST_PO_REVISION") return null;
  return async () => {
    const finished = await workflowsCompleteTask(task.id).then(
      () => true,
      () => false,
    );
    if (finished) recordFinishedTask(task);
    // The task, the order's page, the menu's numbers and the messages.
    await client.invalidateQueries();
    return finished;
  };
}
