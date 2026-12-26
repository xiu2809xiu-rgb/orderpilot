import type { ApiError } from "./errors";
import { apiClient } from "./instance";

/** What the generated code hands over for each call. */
export interface MutatorConfig {
  url: string;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  params?: object;
  data?: unknown;
  /** Generated for a route with a JSON body. Not forwarded: the ApiClient sets its own headers. */
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

/**
 * How long the app waits for one of Spark's answers. The API may take as long
 * as AI_TIMEOUT_MS times its attempts times its tool steps (18 minutes with
 * the defaults), but nobody watches a panel that long: after three minutes
 * the app stops waiting on purpose and the person can stop or ask again. The
 * default of 15 seconds is for calls that read data, and would cut a real
 * model's answer off while the server goes on to store it.
 */
export const SPARK_ANSWER_TIMEOUT_MS = 180_000;

/**
 * A send waits for the mail server: the API gives one send up to 15 seconds
 * and five more for the record, so the app waits longer than that. Giving up
 * sooner would leave the person not knowing whether it went.
 */
export const DRAFT_SEND_TIMEOUT_MS = 30_000;

const SPARK_ASK_PATH = /^\/api\/v1\/spark\/conversations\/[^/]+\/messages$/;
const DRAFT_SEND_PATH = /^\/api\/v1\/drafts\/[^/]+\/send$/;

/** A draft the AI writes waits for a model, as Spark's answer does. */
function asksTheModel(config: MutatorConfig): boolean {
  if (SPARK_ASK_PATH.test(config.url)) return true;
  const { data } = config;
  return (
    config.url === "/api/v1/drafts" &&
    typeof data === "object" &&
    data !== null &&
    "mode" in data &&
    data.mode === "ai"
  );
}

/** The generated code cannot pass a timeout, so the slow routes are found here. */
function timeoutOf(config: MutatorConfig): number | undefined {
  if (config.method !== "POST") return undefined;
  if (DRAFT_SEND_PATH.test(config.url)) return DRAFT_SEND_TIMEOUT_MS;
  return asksTheModel(config) ? SPARK_ANSWER_TIMEOUT_MS : undefined;
}

/**
 * The one door for generated hooks (orval's `mutator`). The request goes
 * through the app's ApiClient, so it carries the CSRF header and the request
 * id, refreshes an expired session once, and fails with an ApiError that holds
 * the traceId. The answer is typed by the OpenAPI document, not parsed again.
 */
export function apiMutator<T>(config: MutatorConfig): Promise<T> {
  return apiClient.request<T>({
    method: config.method,
    url: withQuery(config.url, config.params),
    body: config.data,
    signal: config.signal,
    timeoutMs: timeoutOf(config),
  });
}

/** The error type of a generated hook. */
export type ErrorType<Body> = ApiError & { readonly body?: Body };

/** An array becomes repeated keys, the form a list filter expects. */
export function withQuery(
  url: string,
  params: MutatorConfig["params"],
): string {
  if (!params) return url;
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(params)) {
    if (value === undefined || value === null) continue;
    if (Array.isArray(value)) {
      for (const item of value) query.append(name, String(item));
      continue;
    }
    query.set(
      name,
      typeof value === "object" ? JSON.stringify(value) : String(value),
    );
  }
  const text = query.toString();
  return text === "" ? url : `${url}?${text}`;
}
