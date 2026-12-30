import type { WorkflowTask } from "@orderpilot/shared";
import { useCallback, useEffect, useRef } from "react";

interface Follow {
  kind: "next" | "back";
  taskId: string;
}

/**
 * When a task is done its button leaves with it and focus falls back to the
 * top of the page, so a keyboard user would tab through the whole page for the
 * next task. This moves focus to the button of the task that took its place,
 * or to the sentence there when nothing is left, and back to the task after an
 * Undo. It never takes focus from somewhere the person has already moved to.
 */
export function useTaskFocus(tasks: readonly WorkflowTask[]) {
  const boxRef = useRef<HTMLElement>(null);
  const follow = useRef<Follow | null>(null);

  useEffect(() => {
    const wanted = follow.current;
    if (!wanted) return;
    const there = tasks.some((task) => task.id === wanted.taskId);
    // The list has not followed yet: the task is still in it, or not back in it.
    if (there === (wanted.kind === "next")) return;
    follow.current = null;

    const box = boxRef.current;
    const inHand = () =>
      box?.querySelector<HTMLElement>("[data-task-action]") ??
      box?.querySelector<HTMLElement>("[data-home-lead]");
    if (wanted.kind === "back") {
      const places = [
        ...(box?.querySelectorAll<HTMLElement>("[data-task-id]") ?? []),
      ];
      const place = places.find(
        ({ dataset }) => dataset.taskId === wanted.taskId,
      );
      (place ?? inHand())?.focus();
      return;
    }
    const lost =
      document.activeElement === document.body ||
      document.activeElement === null;
    if (lost) inHand()?.focus();
  }, [tasks]);

  return {
    boxRef,
    followNext: useCallback((task: WorkflowTask) => {
      follow.current = { kind: "next", taskId: task.id };
    }, []),
    followBack: useCallback((task: WorkflowTask) => {
      follow.current = { kind: "back", taskId: task.id };
    }, []),
  };
}
