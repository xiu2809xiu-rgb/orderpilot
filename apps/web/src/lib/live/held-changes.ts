import type { Query, QueryClient } from "@tanstack/react-query";

/** What the server says now, about a query whose page still shows what it said before. */
interface Held {
  /** What the page shows. Once it shows something else, this change is an old story. */
  readonly shown: unknown;
  /** The new answer, or null when the new answer is a refusal: the record is gone, or no longer theirs. */
  readonly fresh: { readonly data: unknown } | null;
}

/**
 * The changes a page has been told of and does not show yet. A page about one
 * record keeps what the person is reading and says that there is something
 * newer; it changes when they ask for it (`whenChanged` in live-queries.ts).
 */
export class HeldChanges {
  readonly #client: QueryClient;
  readonly #held = new Map<Query, Held>();
  readonly #listeners = new Set<() => void>();
  /** Counts what arrived, so that a notice somebody closed comes back for the next change and not for this one. */
  #arrived = 0;

  constructor(client: QueryClient) {
    this.#client = client;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  /** 0 while the page shows the latest; another number for each change that it does not show. */
  readonly latest = (): number => (this.#held.size === 0 ? 0 : this.#arrived);

  hold(query: Query, change: Held): void {
    this.#held.set(query, change);
    this.#arrived += 1;
    this.#tell();
  }

  /** What is held for a query, as long as its page still shows what it showed then. */
  of(query: Query): Held | undefined {
    const change = this.#held.get(query);
    return change?.shown === query.state.data ? change : undefined;
  }

  has(query: Query): boolean {
    return this.#held.has(query);
  }

  drop(query: Query): void {
    if (this.#held.delete(query)) this.#tell();
  }

  /** Nobody looks at it any more, so there is nobody to ask: it is the latest when the page opens again. */
  release(query: Query): void {
    const change = this.of(query);
    this.drop(query);
    if (change) this.#show(query, change);
  }

  /** The person asked for it. */
  showAll(): void {
    const changes = [...this.#held.keys()].flatMap((query) => {
      const change = this.of(query);
      return change ? [{ query, change }] : [];
    });
    this.clear();
    for (const { query, change } of changes) this.#show(query, change);
  }

  clear(): void {
    if (this.#held.size === 0) return;
    this.#held.clear();
    this.#tell();
  }

  #show(query: Query, { fresh }: Held): void {
    if (fresh) {
      this.#client.setQueryData(query.queryKey, fresh.data);
    } else {
      // The page has its own words for a refusal, and finds them by asking.
      void this.#client.invalidateQueries({
        queryKey: query.queryKey,
        exact: true,
      });
    }
  }

  #tell(): void {
    for (const listener of this.#listeners) listener();
  }
}
