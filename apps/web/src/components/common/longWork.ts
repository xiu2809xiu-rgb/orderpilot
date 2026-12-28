import { createElement, type ReactNode } from "react";
import { WorkCard } from "./WorkCard";
import { sayWorking, useWorkStatus } from "./workStatus";

/** Quicker work shows no card: it would only flash past. */
const SHOW_AFTER_MS = 400;

export interface LongWork {
  /** How far the step under way has got: 200 of 1,204 rows. */
  tell: (done: number, total: number) => void;
  /** That step is done, and the one after it begins. */
  next: () => void;
  /** All of it has ended, well or not. The message about that is the caller's. */
  end: () => void;
}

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
 * when the person goes on elsewhere.
 */
export function startWork(label: string, steps = 1): LongWork {
  const id = ++lastId;
  const endWords = sayWorking();
  let state: "quick" | "shown" | "ended" = "quick";
  let step = 0;
  let share = 0;
  let count: { done: number; total: number } | undefined;

  const draw = () => {
    if (state !== "shown") return;
    put(id, createElement(WorkCard, { label, steps, step, share, count }));
  };
  const timer = setTimeout(() => {
    state = "shown";
    draw();
  }, SHOW_AFTER_MS);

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
    end() {
      if (state === "ended") return;
      clearTimeout(timer);
      endWords();
      if (state === "shown") take(id);
      state = "ended";
    },
  };
}
