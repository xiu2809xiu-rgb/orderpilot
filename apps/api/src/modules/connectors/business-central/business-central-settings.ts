import type { Secret } from "../../../common/secret.js";

/**
 * What the Business Central adapter is built from. `AppConfig` fills it from
 * the environment (the one place that reads it) and hands it over: the
 * adapter never sees a `{tenant}` placeholder, only finished addresses.
 */
export interface BusinessCentralSettings {
  /** API v2.0's base, such as `https://host/v2.0/<tenant>/<environment>/api/v2.0`, with no trailing slash. */
  readonly apiUrl: string;
  readonly tokenUrl: string;
  readonly scope: string;
  /** The company's `name`, not its `displayName`. */
  readonly company: string;
  readonly clientId: string;
  readonly clientSecret: Secret;
  /** One attempt, connect to last byte. */
  readonly timeoutMs: number;
  readonly maxAttempts: number;
  /** The whole `read()`: every page and every retry. */
  readonly operationDeadlineMs: number;
  /** The most rows of one resource a read accepts. */
  readonly maxRows: number;
  /** How long a card list (items, customers, vendors) is kept. 0 keeps nothing. */
  readonly cacheSeconds: number;
  /** True when the system behind the URLs is the compose mock. */
  readonly mock: boolean;
}
