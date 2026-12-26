import type { Clock } from "../../common/clock.js";
import {
  WriteFailure,
  isWritable,
  type WritableConnector,
  type WriteResult,
} from "./domain/writable-connector.js";
import type { ApprovedWrite } from "./writes/domain/approved-write.js";
import type {
  ConnectorHealth,
  RecordKind,
  RecordQuery,
  RecordsOf,
  RecordsTogether,
  StockBasis,
  SystemConnector,
} from "./domain/system-connector.js";
import { ConnectorError } from "./domain/system-connector.js";
import type { WriteCommand } from "./writes/domain/write-command.js";

/** The lists a person edits rarely and that no decision hangs on to the second. */
const CARD_KINDS: ReadonlySet<RecordKind> = new Set([
  "items",
  "customers",
  "vendors",
]);

interface Kept {
  readonly at: number;
  readonly records: readonly unknown[];
}

interface Flight {
  readonly kinds: readonly RecordKind[];
  readonly promise: Promise<unknown>;
}

/**
 * Every caller shares the list and its records, so both are frozen: a caller
 * that changed a record in place would change it for every later caller. The
 * records hold only strings, so freezing each one is enough.
 */
function frozen<T>(records: readonly T[]): readonly T[] {
  return Object.freeze(records.map((record) => Object.freeze(record)));
}

/**
 * A Decorator over any connector: a policy about how long, kept out of the
 * adapter because it is not a part of one system's wire.
 *
 * Only a card list (items, customers, vendors, asked with no query) is kept,
 * for `ttlSeconds`. Stock and bank accounts are never kept: a stock figure is
 * a decision input and a bank change is exactly what the bank-detail control
 * compares. What is not kept still shares one read between callers that arrive
 * while it is in flight (single flight), and nothing outlives the read.
 *
 * A failed read keeps nothing, and an expired entry is dropped before the
 * refresh, so a failed refresh can never serve what was there before.
 */
export class CachingConnector implements WritableConnector {
  readonly id: string;
  readonly label: string;
  readonly mock: boolean;
  readonly stockBasis: StockBasis;
  readonly writable: boolean;

  private readonly ttlMs: number;
  private readonly kept = new Map<RecordKind, Kept>();
  private readonly flights = new Map<string, Flight>();
  // Bumped by invalidate, so a read that began earlier cannot store its result.
  private readonly generations = new Map<RecordKind, number>();

  constructor(
    private readonly inner: SystemConnector,
    private readonly clock: Clock,
    ttlSeconds: number,
  ) {
    this.id = inner.id;
    this.label = inner.label;
    this.mock = inner.mock;
    this.stockBasis = inner.stockBasis;
    this.writable = isWritable(inner);
    this.ttlMs = ttlSeconds * 1000;
  }

  supports(kind: RecordKind): boolean {
    return this.inner.supports(kind);
  }

  read<K extends RecordKind>(
    kind: K,
    query: RecordQuery = {},
  ): Promise<RecordsOf<K>> {
    const asked = query.vendorNo !== undefined || query.itemNos !== undefined;
    if (CARD_KINDS.has(kind) && !asked) {
      return this.card(kind) as Promise<RecordsOf<K>>;
    }
    // The order of itemNos is part of the key: it is the order of the answer.
    const key = JSON.stringify([query.vendorNo ?? null, query.itemNos ?? null]);
    return this.flight<RecordsOf<K>>("read", [kind], key, async () =>
      frozen(await this.inner.read(kind, query)),
    );
  }

  async readTogether<K extends RecordKind>(
    kinds: readonly K[],
  ): Promise<RecordsTogether<K>> {
    if (kinds.every((kind) => CARD_KINDS.has(kind))) {
      const pairs = await Promise.all(
        kinds.map(async (kind) => [kind, await this.card(kind)] as const),
      );
      return Object.fromEntries(pairs) as unknown as RecordsTogether<K>;
    }
    // Items and stock must come from one look at the source, so they go whole and keep nothing.
    return this.flight<RecordsTogether<K>>("together", kinds, "", async () => {
      const answer = await this.inner.readTogether(kinds);
      const pairs = kinds.map((kind) => [kind, frozen(answer[kind])] as const);
      return Object.fromEntries(pairs) as unknown as RecordsTogether<K>;
    });
  }

  /** Never kept and never shared: the connector keeps its own short memory of it. */
  health(): Promise<ConnectorHealth> {
    return this.inner.health();
  }

  /**
   * A write goes to the connector as it is. Afterwards what it could have
   * changed is forgotten, including reads in flight that began before it, so
   * the next caller asks the source. A write that was refused or never sent
   * changed nothing; every other end (done, partial, unknown) may have.
   */
  async write(grant: ApprovedWrite): Promise<WriteResult> {
    if (!isWritable(this.inner))
      throw new ConnectorError("write-refused", false);
    try {
      const result = await this.inner.write(grant);
      this.forgetAfter(grant.command);
      return result;
    } catch (error) {
      const changedNothing =
        error instanceof WriteFailure &&
        (error.outcome === "rejected" || error.outcome === "not-sent");
      // A grant refused before sending is a ConnectorError and changed nothing too.
      if (!(error instanceof ConnectorError) && !changedNothing) {
        this.forgetAfter(grant.command);
      }
      throw error;
    }
  }

  private forgetAfter(command: WriteCommand): void {
    switch (command.operation) {
      case "customer.create":
        this.invalidate("customers");
        break;
      case "purchase-order.create":
        this.invalidate("stockLevels");
        this.invalidate("items");
        break;
      case "purchase-order.receive":
        this.invalidate("stockLevels");
        this.invalidate("items");
        this.invalidate("vendors");
        break;
    }
  }

  /** Drops what was kept and forgets reads in flight, so the next caller asks the source. */
  invalidate(kind?: RecordKind): void {
    const kinds = kind === undefined ? [...CARD_KINDS] : [kind];
    for (const each of kinds) {
      this.kept.delete(each);
      this.generations.set(each, this.generationOf(each) + 1);
    }
    for (const [key, flight] of this.flights) {
      if (kind === undefined || flight.kinds.includes(kind)) {
        this.flights.delete(key);
      }
    }
  }

  private async card(kind: RecordKind): Promise<readonly unknown[]> {
    if (this.ttlMs > 0) {
      const entry = this.kept.get(kind);
      if (entry !== undefined) {
        if (this.clock.now().getTime() - entry.at < this.ttlMs) {
          return entry.records;
        }
        this.kept.delete(kind);
      }
    }
    const began = this.generationOf(kind);
    return this.flight("read", [kind], "", async () => {
      const records = frozen(await this.inner.read(kind));
      if (this.ttlMs > 0 && began === this.generationOf(kind)) {
        this.kept.set(kind, { at: this.clock.now().getTime(), records });
      }
      return records;
    });
  }

  private generationOf(kind: RecordKind): number {
    return this.generations.get(kind) ?? 0;
  }

  private flight<T>(
    operation: string,
    kinds: readonly RecordKind[],
    query: string,
    start: () => Promise<T>,
  ): Promise<T> {
    const key = `${operation}|${[...kinds].sort().join(",")}|${query}`;
    const running = this.flights.get(key);
    if (running !== undefined) return running.promise as Promise<T>;
    const promise = start();
    const flight: Flight = { kinds, promise };
    this.flights.set(key, flight);
    // Removed when it settles, success or failure, unless invalidate already replaced it.
    const forget = (): void => {
      if (this.flights.get(key) === flight) this.flights.delete(key);
    };
    promise.then(forget, forget);
    return promise;
  }
}
