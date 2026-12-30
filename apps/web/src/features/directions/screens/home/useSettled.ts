import { useCallback, useEffect, useRef } from "react";

/** A second press of a double click comes well within this. */
const SETTLE_MS = 600;

/**
 * Tells whether the task in hand has stood in its place for a moment. When a
 * task is done, the next one's button appears under the same finger, so the
 * second press of a double click would do a task nobody has read, or open its
 * page. The first task of a visit has replaced nothing and can be pressed at
 * once.
 */
export function useSettled(taskId: string | undefined): () => boolean {
  const seen = useRef({ id: taskId, since: Number.NEGATIVE_INFINITY });
  useEffect(() => {
    const before = seen.current;
    if (before.id === taskId) return;
    seen.current = {
      id: taskId,
      since: before.id === undefined ? before.since : performance.now(),
    };
  }, [taskId]);
  return useCallback(
    () => performance.now() - seen.current.since > SETTLE_MS,
    [],
  );
}
