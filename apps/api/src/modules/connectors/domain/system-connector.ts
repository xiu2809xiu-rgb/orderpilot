import { DomainError } from "../../../common/domain-error.js";
import type { RecordMap } from "./records.js";

/**
 * The named kinds of record a connector reads. There is no mail kind yet: a
 * kind is added with the story that needs it, never named ahead of it.
 */
export const RECORD_KINDS = [
  "items",
  "customers",
  "vendors",
  "vendorBankAccounts",
  "stockLevels",
] as const;
export type RecordKind = (typeof RECORD_KINDS)[number];

/**
 * Narrows a read. `vendorNo` applies to `vendorBankAccounts` only, and
 * `itemNos` to `stockLevels` only: every other kind ignores both.
 */
export interface RecordQuery {
  readonly vendorNo?: string;
  /** The items whose stock is wanted, answered in the order they first appear. */
  readonly itemNos?: readonly string[];
}

export type RecordsOf<K extends RecordKind> = readonly RecordMap[K][];

export type RecordsTogether<K extends RecordKind> = {
  readonly [P in K]: RecordsOf<P>;
};

/**
 * What a source's Qty. on Sales Order includes. Business Central's own
 * flowfield sums every open sales line, so a line that waits on an SPR is in
 * it; the synthetic set leaves such a line out. The item page words its labels
 * from this fact, not from a guess.
 */
export type StockBasis = "net-of-held-out" | "all-open-lines";

export interface ConnectorHealth {
  readonly status: "up" | "degraded" | "down";
  readonly checkedAt: string;
  /** A fixed phrase, never a secret, a token, a URL or an answer's text. */
  readonly detail: string;
}

/**
 * One spoke of the hub: the way the app reads one external system. The app
 * depends on this port and never on a vendor's API. Reads are open to
 * the app; a write needs a grant that a second person's approval made
 * (`WritableConnector`).
 */
export interface SystemConnector {
  /** `offline` today. */
  readonly id: string;
  /** Shown wherever its data is shown. */
  readonly label: string;
  /** True while the data is synthetic. */
  readonly mock: boolean;
  readonly stockBasis: StockBasis;
  /** True when the connector can write, and then only for an approved grant (WritableConnector). */
  readonly writable: boolean;
  supports(kind: RecordKind): boolean;
  read<K extends RecordKind>(
    kind: K,
    query?: RecordQuery,
  ): Promise<RecordsOf<K>>;
  /**
   * Several kinds from one look at the source, so a join between them (a card
   * and its stock) can never mix two dates when the source turns over.
   */
  readTogether<K extends RecordKind>(
    kinds: readonly K[],
  ): Promise<RecordsTogether<K>>;
  health(): Promise<ConnectorHealth>;
}

export type ConnectorFailure =
  | "timeout"
  | "network"
  | "auth"
  | "bad-status"
  | "bad-shape"
  | "unsupported"
  | "company-not-found"
  | "write-refused";

/**
 * A connector could not answer. It is always 503 `UPSTREAM_UNAVAILABLE` in the
 * one envelope, with no details: the reason goes to the log, not the person.
 * `retryable` tells the caller whether trying again can help. `diagnostic` is
 * for the log only: paths and codes, never a value, an id or a URL.
 */
export class ConnectorError extends DomainError {
  readonly diagnostic: string | null;
  /** The other system's own error code on a refused write, never its message. */
  readonly remoteCode: string | null;

  constructor(
    readonly reason: ConnectorFailure,
    readonly retryable: boolean,
    message = "The connection to the other system did not answer. Try again, and quote the trace id if it keeps happening.",
    diagnostic?: string,
    remoteCode?: string,
  ) {
    super("UPSTREAM_UNAVAILABLE", message);
    this.diagnostic = diagnostic ?? null;
    this.remoteCode = remoteCode ?? null;
  }
}
