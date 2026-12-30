import type { LiveList } from "@orderpilot/shared";
import { LIVE_LIST_NAMES } from "@orderpilot/shared";
import type {
  Query,
  QueryCacheNotifyEvent,
  QueryClient,
} from "@tanstack/react-query";
import { ApiError } from "@/lib/api/errors";
import { anyFormOpen } from "@/lib/dirty-forms";
import { isHere, onPresence } from "@/lib/presence";
import type { HeldChanges } from "./held-changes";
import {
  broughtBy,
  isAbout,
  isLive,
  looksTheSame,
  whenChanged,
} from "./live-queries";

/** A change is asked about after a short wait, a little different on each page, so that they do not all ask at once. */
export const FIRST_MS = 300;
export const SPREAD_MS = 700;
/** This many rounds may follow each other at once, and one more every ten seconds after that. */
export const ROUNDS_AT_ONCE = 5;
export const NEXT_ROUND_MS = 10_000;
/** How soon to look again at what waits for the person, or for a request of its own. */
export const LOOK_AGAIN_MS = 1_000;
/** Within this time of opening a page nobody has read it yet. */
export const JUST_OPENED_MS = 5_000;

/** The server's own no, which asking again does not change: gone, not allowed, or not valid. */
const isRefusal = (error: unknown) =>
  error instanceof ApiError && [400, 403, 404, 410, 422].includes(error.status);

/**
 * Brings the open page up to date when the server tells that a list has
 * changed. It asks in the background, with the query's own function, and hands
 * over an answer only when it is there: no loading state, no error where there
 * was a list, and nothing at all when the answer is the same. A list keeps its
 * rows while a person is in the middle of something, however the news came, so
 * nothing else may ask for a live list in the background.
 */
export class LiveRefresher {
  readonly #client: QueryClient;
  readonly #held: HeldChanges;
  readonly #busy: () => boolean;
  readonly #catchUp: () => Promise<boolean>;
  /** Active queries that may be out of date. */
  readonly #waiting = new Set<Query>();
  readonly #asking = new Set<Query>();
  readonly #stopped = new AbortController();
  readonly #unsubscribe: () => void;
  readonly #stopWatching: () => void;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #rounds = ROUNDS_AT_ONCE;
  #countedAt = performance.now();

  constructor(
    client: QueryClient,
    held: HeldChanges,
    /** Whether a person is in the middle of something a list must not change under. */
    busy: () => boolean,
    /** Makes sure that this page belongs to the person who asks. False when that could not be found out. */
    catchUp: () => Promise<boolean>,
  ) {
    this.#client = client;
    this.#held = held;
    this.#busy = busy;
    this.#catchUp = catchUp;
    this.#unsubscribe = client.getQueryCache().subscribe((event) => {
      this.#onQueryEvent(event);
    });
    this.#stopWatching = onPresence(() => {
      this.#schedule();
    });
  }

  /** These lists have changed. */
  told(lists: readonly LiveList[]): void {
    this.#markAll((query) => isAbout(query, lists));
  }

  /** The stream has just opened, and what changed before that was not told: everything live may be out of date. */
  opened(): void {
    this.told(LIVE_LIST_NAMES);
  }

  /**
   * Time to look, because nobody tells of a change at the moment. A page about
   * one record is left out: it is asked about when the stream opens.
   */
  look(): void {
    this.#markAll((query) => isLive(query) && whenChanged(query) !== "tell");
  }

  stop(): void {
    this.#stopped.abort();
    clearTimeout(this.#timer);
    this.#unsubscribe();
    this.#stopWatching();
    this.#held.clear();
  }

  #markAll(isMeant: (query: Query) => boolean): void {
    for (const query of this.#client.getQueryCache().getAll()) {
      if (!isMeant(query)) continue;
      // Nobody looks at an inactive one: the page that needs it next asks then.
      if (query.isActive()) this.#waiting.add(query);
      else query.invalidate();
    }
    this.#schedule();
  }

  #schedule(wait = this.#nextRound()): void {
    if (this.#stopped.signal.aborted) return;
    if (this.#timer !== undefined || this.#waiting.size === 0) return;
    this.#timer = setTimeout(() => {
      this.#timer = undefined;
      void this.#round();
    }, wait);
  }

  /** How long until the next round may start. */
  #nextRound(): number {
    const now = performance.now();
    this.#rounds = Math.min(
      ROUNDS_AT_ONCE,
      this.#rounds + (now - this.#countedAt) / NEXT_ROUND_MS,
    );
    this.#countedAt = now;
    const first = FIRST_MS + Math.random() * SPREAD_MS;
    return first + Math.max(0, 1 - this.#rounds) * NEXT_ROUND_MS;
  }

  async #round(): Promise<void> {
    // Nobody would see it. It is asked for when somebody is back.
    if (!isHere()) return;
    // The cookies are the browser's and not this tab's. Once somebody else has
    // signed in at another tab, the answers are for them, and so must the page be.
    if (!(await this.#catchUp())) {
      // This counts as a round, or a server that is away would be asked every second.
      this.#rounds -= 1;
      this.#schedule();
      return;
    }
    if (this.#stopped.signal.aborted) return;
    const due = this.#due();
    if (due.length > 0) {
      this.#rounds -= 1;
      await Promise.all(
        due.map(async (query) => {
          await this.#ask(query);
          this.#dropItsCounts(query);
        }),
      );
      this.#schedule();
    } else {
      this.#schedule(LOOK_AGAIN_MS);
    }
  }

  /** Takes out of the waiting ones those that can be asked for now. */
  #due(): Query[] {
    // The person's own change is on its way, and its page asks again when it is done.
    if (this.#client.isMutating() > 0) return [];
    for (const query of [...this.#waiting]) {
      const page = this.#pageOf(query);
      if (page && !this.#asking.has(page)) this.#waiting.add(page);
    }
    return [...this.#waiting].filter((query) => {
      if (!query.isActive()) {
        this.#waiting.delete(query);
        query.invalidate();
        return false;
      }
      // Its own request may have left before the change: look again when it is back.
      if (query.state.fetchStatus !== "idle") return false;
      if (this.#asking.has(query)) return false;
      if (this.#pageOf(query) || this.#mustStay(query)) return false;
      this.#waiting.delete(query);
      return true;
    });
  }

  /**
   * The open page whose list this query counts. Its answer brings the count, so
   * that the number and the rows it stands for change together. The count waits
   * until then, or until the page is closed, and is asked for by itself.
   */
  #pageOf(query: Query): Query | undefined {
    const hash = broughtBy(query);
    const page =
      hash === undefined ? undefined : this.#client.getQueryCache().get(hash);
    return page?.isActive() ? page : undefined;
  }

  /** The counts that waited for this page have come with its answer, unless it waits for another one. */
  #dropItsCounts(page: Query): void {
    if (this.#waiting.has(page)) return;
    for (const query of this.#waiting) {
      if (this.#pageOf(query) === page) this.#waiting.delete(query);
    }
  }

  /** Whether its rows must not move now, because a person is in the middle of something. */
  #mustStay(query: Query): boolean {
    return whenChanged(query) === "refresh" && this.#busy();
  }

  async #ask(query: Query): Promise<void> {
    const { queryFn } = query.options;
    if (typeof queryFn !== "function") return;
    const before = query.state;
    this.#asking.add(query);
    let answer: { data: unknown } | null = null;
    try {
      const data = await queryFn({
        client: this.#client,
        queryKey: query.queryKey,
        signal: this.#stopped.signal,
        meta: query.meta,
      });
      answer = { data };
    } catch (error) {
      if (!isRefusal(error)) {
        // No answer at all is no news. The next round asks again.
        this.#waiting.add(query);
        return;
      }
    } finally {
      this.#asking.delete(query);
    }
    if (this.#stopped.signal.aborted) return;
    if (query.state !== before) {
      // The page did something with it meanwhile, or belongs to another person now.
      if (query.isActive()) this.#waiting.add(query);
      return;
    }
    if (answer) this.#answered(query, answer.data);
    else this.#refused(query);
  }

  #answered(query: Query, data: unknown): void {
    const { state } = query;
    if (state.status === "success" && looksTheSame(state.data, data)) {
      // The change was about another record, or was taken back.
      this.#held.drop(query);
      return;
    }
    if (this.#mustStay(query)) {
      // They have begun something while the answer was on its way.
      this.#waiting.add(query);
      return;
    }
    if (whenChanged(query) !== "tell" || !this.#isTaken(query)) {
      this.#client.setQueryData(query.queryKey, data);
      return;
    }
    // The same news a second time is not another change.
    const known = this.#held.of(query)?.fresh;
    if (known && looksTheSame(known.data, data)) return;
    this.#held.hold(query, { shown: state.data, fresh: { data } });
  }

  #refused(query: Query): void {
    // A page that already shows a refusal has nothing to lose, and nothing new to say.
    if (query.state.status === "error") return;
    if (this.#mustStay(query)) {
      this.#waiting.add(query);
      return;
    }
    if (whenChanged(query) === "tell") {
      if (this.#held.of(query)?.fresh === null) return;
      this.#held.hold(query, { shown: query.state.data, fresh: null });
    } else {
      void this.#client.invalidateQueries({
        queryKey: query.queryKey,
        exact: true,
      });
    }
  }

  /**
   * Whether the page must be left as it is: somebody may have read the answer
   * by now, or a form has copied it, which would not follow a new one.
   */
  #isTaken({ state }: Query): boolean {
    return (
      state.status === "success" &&
      (anyFormOpen() ||
        state.dataUpdateCount > 1 ||
        Date.now() - state.dataUpdatedAt >= JUST_OPENED_MS)
    );
  }

  #onQueryEvent(event: QueryCacheNotifyEvent): void {
    const query = event.query as Query;
    if (event.type === "removed") {
      this.#held.drop(query);
    } else if (event.type === "observerRemoved") {
      if (!query.isActive()) this.#held.release(query);
    } else if (event.type === "updated" && this.#held.has(query)) {
      if (this.#held.of(query)) return;
      // The page has moved on by itself, after a press. What it shows now may be newer or older than what is held.
      this.#held.drop(query);
      if (query.isActive()) this.#waiting.add(query);
      this.#schedule();
    }
  }
}
