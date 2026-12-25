import { Secret } from "../common/secret.js";
import type { BusinessCentralSettings } from "../modules/connectors/business-central/business-central-settings.js";
import type { Env } from "./env.schema.js";

const TENANT = "{tenant}";
const ENVIRONMENT = "{environment}";

function isAllowed(
  value: string,
  allowed: (ch: string) => boolean,
  max: number,
): boolean {
  if (value.length === 0 || value.length > max) return false;
  for (const ch of value) if (!allowed(ch)) return false;
  return true;
}

const isAlnum = (ch: string): boolean =>
  (ch >= "a" && ch <= "z") ||
  (ch >= "A" && ch <= "Z") ||
  (ch >= "0" && ch <= "9");

/** Plain character tests, never a pattern built from a string. */
export const isTenantId = (value: string): boolean =>
  isAllowed(
    value,
    (ch) => isAlnum(ch) || ch === "." || ch === "_" || ch === "-",
    64,
  );

export const isEnvironmentName = (value: string): boolean =>
  isAllowed(value, (ch) => isAlnum(ch) || ch === "_" || ch === "-", 64);

/** Whether a URL still holds a placeholder that needs its value. */
export const needsTenant = (url: string | undefined): boolean =>
  url?.includes(TENANT) === true;
export const needsEnvironment = (url: string | undefined): boolean =>
  url?.includes(ENVIRONMENT) === true;

function fill(url: string, env: Env): string {
  const tenant = encodeURIComponent(env.BC_TENANT_ID ?? "");
  const environment = encodeURIComponent(env.BC_ENVIRONMENT ?? "");
  let filled = url.split(TENANT).join(tenant);
  filled = filled.split(ENVIRONMENT).join(environment);
  while (filled.endsWith("/")) filled = filled.slice(0, -1);
  return filled;
}

/**
 * The adapter's settings from a parsed environment, or null when the source
 * is not Business Central. The schema has already checked every part, so a
 * missing one here is a bug, not input.
 */
export function buildBusinessCentralSettings(
  env: Env,
): BusinessCentralSettings | null {
  if (env.MASTER_DATA_SOURCE !== "business-central") return null;
  const {
    BC_API_URL: apiUrl,
    BC_TOKEN_URL: tokenUrl,
    BC_COMPANY: company,
    BC_CLIENT_ID: clientId,
    BC_CLIENT_SECRET: clientSecret,
  } = env;
  if (
    apiUrl === undefined ||
    tokenUrl === undefined ||
    company === undefined ||
    clientId === undefined ||
    clientSecret === undefined
  ) {
    throw new Error("The Business Central settings were not checked.");
  }
  return {
    apiUrl: fill(apiUrl, env),
    tokenUrl: fill(tokenUrl, env),
    scope: env.BC_SCOPE,
    company,
    clientId,
    clientSecret: new Secret(clientSecret),
    timeoutMs: env.BC_TIMEOUT_MS,
    maxAttempts: env.BC_MAX_ATTEMPTS,
    operationDeadlineMs: env.BC_OPERATION_DEADLINE_MS,
    maxRows: env.BC_MAX_ROWS,
    cacheSeconds: env.BC_CACHE_SECONDS,
    mock: env.BC_IS_MOCK,
  };
}
