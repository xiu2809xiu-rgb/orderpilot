import type { WorkflowTask } from "@orderpilot/shared";
import { useQueryClient } from "@tanstack/react-query";
import { getDraftsListQueryKey } from "@/lib/api/generated/endpoints/drafts/drafts";
import { workflowsCompleteTask } from "@/lib/api/generated/endpoints/workflows/workflows";
import { recordFinishedTask } from "@/lib/done-today";

/**
 * A request for a revised PO that was sent is what Support's task asked for, so
 * the task is finished with it. Null while the person has no such task. The
 * message has left by then, whatever comes of this, so a failure here is never
 * the send's: the answer says no, the task stays open, and the message's card
 * says how to finish it. The messages are read again by who sent this one.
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
    // The order's page and the menu's numbers follow, and nobody waits for them.
    const [messages] = getDraftsListQueryKey();
    void client.invalidateQueries({
      predicate: ({ queryKey }) => queryKey[0] !== messages,
    });
    return finished;
  };
}
