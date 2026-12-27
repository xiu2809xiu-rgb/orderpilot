import { liveChangeSchema, type LiveList } from "@orderpilot/shared";
import { ApiError } from "@/lib/api/errors";
import { isHere, onPresence } from "@/lib/presence";
import { readEvents } from "./read-events";

/** The server says something every 25 seconds. After this long without a word the line is dead. */
export const SILENCE_MS = 70_000;
/** A tab that somebody looks away from for a moment keeps its stream. */
export const HIDDEN_MS = 5_000;
/** The wait before the next try: it doubles each time, up to the longest. */
export const FIRST_WAIT_MS = 1_000;
export const LONGEST_WAIT_MS = 60_000;
/** A stream that lived this long was a good one, so the waits start small again. */
export const GOOD_MS = 30_000;

export interface LiveConnectionOptions {
  /** Opens the stream. The signal ends it. */
  open: (signal: AbortSignal) => Promise<ReadableStream<Uint8Array>>;
  /** The stream is open. What changed before this moment was not told. */
  onOpen: () => void;
  onChange: (lists: readonly LiveList[]) => void;
}

/** How long to wait: spread out, so that the pages of a restarted server do not all come back at once. */
function waitFor(failures: number, error: unknown): number {
  const base = FIRST_WAIT_MS * 2 ** failures * (1 + Math.random());
  const asked =
    error instanceof ApiError ? (error.retryAfterSeconds ?? 0) * 1_000 : 0;
  return Math.max(asked, Math.min(base, LONGEST_WAIT_MS));
}

/**
 * Keeps one stream of live updates open for as long as somebody is at the tab,
 * and opens it again when it ends: the server ends it with the sign-in, with a
 * change of rights and when it restarts. A hidden tab gives its stream up,
 * because nobody sees what it would refresh and a browser that speaks HTTP/1.1
 * has only six connections for all the tabs of a site. One that is in front of
 * nobody keeps it, because an open stream costs nothing, but opens no other.
 *
 * Returns the way to stop.
 */
export function keepConnected(options: LiveConnectionOptions): () => void {
  let failures = 0;
  /** Set while a stream is open or on its way. */
  let current: AbortController | null = null;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let hidden: ReturnType<typeof setTimeout> | undefined;

  async function follow(attempt: AbortController) {
    let openedAt = Number.POSITIVE_INFINITY;
    let failure: unknown;
    let silence: ReturnType<typeof setTimeout> | undefined;
    const heard = () => {
      clearTimeout(silence);
      silence = setTimeout(() => {
        attempt.abort();
      }, SILENCE_MS);
    };
    try {
      const body = await options.open(attempt.signal);
      attempt.signal.throwIfAborted();
      openedAt = performance.now();
      heard();
      options.onOpen();
      for await (const data of readEvents(body)) {
        heard();
        if (data === null) continue;
        const { lists } = liveChangeSchema.parse(JSON.parse(data));
        if (lists.length > 0) options.onChange(lists);
      }
    } catch (error) {
      // Whatever it was, what may have been missed is asked for when the next one opens.
      failure = error;
    } finally {
      clearTimeout(silence);
    }
    // Given up on purpose, or replaced: somebody else decides what comes next.
    if (current !== attempt) return;
    current = null;
    if (performance.now() - openedAt >= GOOD_MS) failures = 0;
    retry = setTimeout(connect, waitFor(failures, failure));
    failures += 1;
  }

  function connect() {
    clearTimeout(retry);
    retry = undefined;
    if (current || !isHere()) return;
    current = new AbortController();
    void follow(current);
  }

  function giveUp() {
    clearTimeout(retry);
    retry = undefined;
    const open = current;
    current = null;
    open?.abort();
  }

  function onBack() {
    // A wait that is still running was asked for, by the server or by its silence.
    if (retry === undefined) connect();
  }

  function onVisibility() {
    clearTimeout(hidden);
    if (document.visibilityState === "hidden") {
      hidden = setTimeout(giveUp, HIDDEN_MS);
    } else {
      onBack();
    }
  }

  const stopWatching = onPresence(onBack);
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("online", connect);
  connect();

  return () => {
    clearTimeout(hidden);
    stopWatching();
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("online", connect);
    giveUp();
  };
}
