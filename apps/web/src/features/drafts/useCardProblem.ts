import { useState } from "react";
import {
  hasEnded,
  problemOf,
  type DraftAction,
  type Problem,
} from "./problems";
import { statusOfDraft } from "./useDraftActions";
import { useReload } from "./useReload";

/** What went wrong with one card, and the one way to read it again. */
export function useCardProblem(id: string, onEnded: () => void) {
  const reload = useReload();
  const [problem, setProblem] = useState<
    (Problem & { loadFailed?: boolean }) | null
  >(null);
  const [loading, setLoading] = useState(false);

  async function fail(action: DraftAction, error: unknown): Promise<void> {
    const found = await problemOf(action, error, () => statusOfDraft(id));
    if (hasEnded(found.kind) || found.kind === "disabled") {
      // Shown as it is now; a read that fails leaves the list to say so.
      await reload().catch(() => undefined);
      if (hasEnded(found.kind)) onEnded();
    }
    setProblem(found);
  }

  /** True when the list was read, so the card can be trusted again. */
  async function load(): Promise<boolean> {
    setLoading(true);
    try {
      await reload();
      setProblem(null);
      return true;
    } catch {
      setProblem((held) => held && { ...held, loadFailed: true });
      return false;
    } finally {
      setLoading(false);
    }
  }

  return {
    problem,
    loading,
    fail,
    load,
    clear: () => {
      setProblem(null);
    },
  };
}
