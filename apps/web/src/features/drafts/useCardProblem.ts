import { skipToken, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useSessionStore } from "@/stores/session";
import {
  hasEnded,
  problemOf,
  type DraftAction,
  type Problem,
} from "./problems";
import { statusOfDraft } from "./useDraftActions";
import { useReload } from "./useReload";

type Held = (Problem & { loadFailed?: boolean }) | null;

/**
 * What went wrong with one card, and the one way to read it again. It is held
 * outside the card: a person who looks at another tab and comes back must not
 * find the buttons back on a message nobody has read again.
 */
export function useCardProblem(id: string, onEnded: () => void) {
  const reload = useReload();
  const client = useQueryClient();
  // Per person: nothing one person was shown stays for the next one.
  const userId = useSessionStore((state) => state.session?.user.id);
  const key = ["drafts", "problem", userId, id];
  const problem =
    useQuery<Held>({ queryKey: key, queryFn: skipToken }).data ?? null;
  const setProblem = (next: Held | ((held: Held | undefined) => Held)) => {
    client.setQueryData<Held>(key, next);
  };
  const [loading, setLoading] = useState(false);

  async function fail(action: DraftAction, error: unknown): Promise<void> {
    const found = await problemOf(action, error, () => statusOfDraft(id));
    if (hasEnded(found.kind) && action === "save") {
      // What a person typed goes only by a press of theirs, so the message is
      // read again when they ask for it, and the editor stays until then.
      setProblem({ ...found, unread: true });
      return;
    }
    if (hasEnded(found.kind) || found.kind === "disabled") {
      // Shown as it is now. If that read fails, the card does not say it is.
      const read = await reload().then(
        () => true,
        () => false,
      );
      if (hasEnded(found.kind)) {
        if (!read) {
          setProblem({ ...found, unread: true });
          return;
        }
        onEnded();
      }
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
      setProblem((held) => (held ? { ...held, loadFailed: true } : null));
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
