import type { SystemConnector } from "./domain/system-connector.js";

/** The injection token for the narrow view of the connector. */
export const CONNECTOR_PROBE = Symbol("CONNECTOR_PROBE");

/**
 * All that may be asked of the connector by a module that must never read
 * records: who it is, what it supports, and how it is. `read()` is not in it,
 * so role masking in `MasterDataService` cannot be bypassed by asking the
 * status module's way.
 */
export type ConnectorProbe = Pick<
  SystemConnector,
  "id" | "label" | "mock" | "stockBasis" | "writable" | "supports" | "health"
>;
