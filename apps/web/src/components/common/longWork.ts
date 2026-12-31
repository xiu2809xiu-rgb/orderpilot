import { createElement, type ReactNode } from "react";
import { useSessionStore } from "@/stores/session";
import { WorkCard, type WorkUnit } from "./WorkCard";
import { sayWorking, useWorkStatus } from "./workStatus";

/** Quicker work shows no card: it would only flash past. */
const SHOW_AFTER_MS = 400;

export interface LongWork {
  /** How far the step under way has got: 200 of 1,204 rows, or of whatever it counts. */
  tell: (done: number, total: number) => void;
  /** That step is done, and the one after it begins. */
  next: () => void;
  /** All of it has ended, well or not. The message about that is the caller's. */
  end: () => void;
  /** True once it has ended, also when the person who started it has gone. */
  isOver: () => boolean;
  /** Aborts when that person goes, so that a request of theirs ends with them. */
  gone: AbortSignal;
}

const personNow = () => useSessionStore.getState().session?.user.id;

let lastId = 0;

function put(id: number, card: ReactNode) {
  useWorkStatus.setState(({ cards }) => ({
    cards: new Map(cards).set(id, card),
  }));
}

function take(id: number) {
  useWorkStatus.setState(({ cards }) => ({
    cards: new Map([...cards].filter(([other]) => other !== id)),
  }));
}

/**
 * Shows how far something long has got, in the corner where messages come, once
 * it has taken a while. It belongs to the work and not to a page, so it stays
 * when the person goes on elsewhere. It is theirs alone: it ends when they sign
 * out, and whoever signs in after them never sees it.
 */
export function startWork(
  label: string,
  steps = 1,
  unit: WorkUnit = "rows",
): LongWork {
  const id = ++lastId;
  const person = personNow();
  const endWords = sayWorking();
  const gone = new AbortController();
  let state: "quick" | "shown" | "ended" = "quick";
  let step = 0;
  let share = 0;
  let count: { done: number; total: number } | undefined;

  const draw = () => {
    if (state !== "shown") return;
    put(
      id,
      createElement(WorkCard, { label, steps, step, share, count, unit }),
    );
  };
  const timer = setTimeout(() => {
    state = "shown";
    draw();
  }, SHOW_AFTER_MS);

  const end = () => {
    if (state === "ended") return;
    clearTimeout(timer);
    forgetPerson();
    endWords();
    if (state === "shown") take(id);
    state = "ended";
  };
  const forgetPerson = useSessionStore.subscribe(() => {
    if (personNow() === person) return;
    end();
    gone.abort();
  });

  return {
    tell(done, total) {
      count = { done, total };
      share = total > 0 ? done / total : 0;
      draw();
    },
    next() {
      step += 1;
      share = 0;
      draw();
    },
    end,
    isOver: () => state === "ended",
    gone: gone.signal,
  };
}
