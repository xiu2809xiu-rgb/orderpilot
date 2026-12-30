import { DEMO_ACCOUNTS } from "../../auth/demo-accounts.js";
import type { AppConfig } from "../../config/app-config.js";

/** What the database says about itself. */
export interface DatabaseFacts {
  /** True when the seed started its audit trail. */
  readonly seeded: boolean;
  readonly accountEmails: readonly string[];
}

/**
 * Why these settings are not the demo's, or null when they are. It is asked
 * before a connection is made. The words name a setting, never an address.
 */
export function refusalOfSettings(
  config: Pick<AppConfig, "appEnv" | "demoMode" | "dataOrigin">,
): string | null {
  if (config.appEnv !== "demo") {
    return `APP_ENV is "${config.appEnv}". Only the demo is ever reset.`;
  }
  if (!config.demoMode) {
    return "DEMO_MODE is off. Only the demo is ever reset.";
  }
  if (config.dataOrigin !== "synthetic") {
    return `DATA_ORIGIN is "${config.dataOrigin}". Only synthetic data is ever reset.`;
  }
  return null;
}

/**
 * Why this database is not the demo's, or null when it is. The settings say
 * where the app runs, and a copied one can be wrong. So the database is asked
 * too: the seed started it, and nobody but the demo's own accounts is in it.
 */
export function refusalOfDatabase(facts: DatabaseFacts): string | null {
  if (!facts.seeded) {
    return "The seed did not start this database, so it is not the demo's.";
  }
  const own = new Set(DEMO_ACCOUNTS.map((account) => account.email));
  const others = facts.accountEmails.filter((email) => !own.has(email)).length;
  if (others > 0) {
    return `${String(others)} ${others === 1 ? "account is" : "accounts are"} not the demo's own, so this is not the demo's database.`;
  }
  return null;
}
