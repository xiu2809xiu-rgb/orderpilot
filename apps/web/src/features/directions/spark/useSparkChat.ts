import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { SparkMessage } from "@orderpilot/shared";
import { ServerAnswerer, type SparkAnswerer } from "./sparkAnswerer";
import { problemOf, turnsOf, type Turn } from "./sparkTurns";

export type { Turn, TurnPhase } from "./sparkTurns";

const secondsSince = (started: number) => (performance.now() - started) / 1000;

/**
 * The conversation of the Spark panel. A question is sent to the answerer
 * and its turn thinks until the answer, or the reason there is none, comes
 * back. Only one turn works at a time; `stop` abandons it where it is. The
 * answerer is the seam: by default it is the API.
 */
export function useSparkChat(given?: SparkAnswerer) {
  const answerer = useMemo(() => given ?? new ServerAnswerer(), [given]);
  const [turns, setTurns] = useState<Turn[]>([]);
  /** The turn whose result has just arrived: the panel says it once, aloud. */
  const [announced, setAnnounced] = useState<number | null>(null);
  const running = useRef<{ id: number; controller: AbortController } | null>(
    null,
  );
  const next = useRef(1);

  const abandon = useCallback(() => {
    running.current?.controller.abort();
    running.current = null;
  }, []);
  useEffect(() => abandon, [abandon]);

  const update = useCallback((id: number, change: Partial<Turn>) => {
    setTurns((all) =>
      all.map((turn) => (turn.id === id ? { ...turn, ...change } : turn)),
    );
  }, []);

  /** Asks for turn `id`, which is already on screen as thinking. */
  const run = useCallback(
    (id: number, question: string) => {
      abandon();
      const controller = new AbortController();
      running.current = { id, controller };
      const startedAt = performance.now();
      update(id, {
        phase: "thinking",
        answer: null,
        problem: null,
        startedAt,
        seconds: null,
      });
      setAnnounced(null);
      answerer.answer(question, controller.signal).then(
        ({ answer }) => {
          if (controller.signal.aborted) return;
          running.current = null;
          update(id, {
            phase: answer.status === "FAILED" ? "failed" : "answered",
            answer,
            fresh: true,
            seconds: secondsSince(startedAt),
          });
          setAnnounced(id);
        },
        (error: unknown) => {
          // Stopping has already settled the turn.
          if (controller.signal.aborted) return;
          running.current = null;
          update(id, {
            phase: "problem",
            problem: problemOf(error),
            seconds: secondsSince(startedAt),
          });
          setAnnounced(id);
        },
      );
    },
    [abandon, answerer, update],
  );

  const send = useCallback(
    (question: string) => {
      const id = next.current;
      next.current += 1;
      setTurns((all) => [
        ...all,
        {
          id,
          question,
          phase: "thinking",
          answer: null,
          problem: null,
          fresh: false,
          startedAt: performance.now(),
          seconds: null,
        },
      ]);
      run(id, question);
    },
    [run],
  );

  /** Asks the same question again, in the same place in the thread. */
  const retry = useCallback(
    (id: number) => {
      const turn = turns.find((candidate) => candidate.id === id);
      if (turn) run(id, turn.question);
    },
    [run, turns],
  );

  const stop = useCallback(() => {
    const current = running.current;
    if (current === null) return;
    // Only this side lets go: the server may still finish the answer, and then
    // it is in the conversation when it is opened again.
    abandon();
    update(current.id, { phase: "stopped" });
    setTurns((all) =>
      all.map((turn) =>
        turn.id === current.id
          ? { ...turn, seconds: secondsSince(turn.startedAt) }
          : turn,
      ),
    );
  }, [abandon, update]);

  const reset = useCallback(() => {
    abandon();
    answerer.forget();
    setAnnounced(null);
    setTurns([]);
  }, [abandon, answerer]);

  /** Shows a stored conversation, and goes on in it with the next question. */
  const show = useCallback(
    (conversationId: string, messages: readonly SparkMessage[]) => {
      abandon();
      answerer.resume(conversationId);
      setAnnounced(null);
      const opened = turnsOf(messages, next.current);
      next.current += opened.length;
      setTurns(opened);
    },
    [abandon, answerer],
  );

  const last = turns[turns.length - 1];
  const busy = last?.phase === "thinking";
  return { turns, busy, announced, send, retry, stop, reset, show };
}
