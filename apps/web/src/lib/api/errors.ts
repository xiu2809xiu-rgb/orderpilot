import type { ErrorCode, FieldIssue } from "@orderpilot/shared";

/** The API answered with the error envelope. Switch on `code`, never on `message`. */
export class ApiError extends Error {
  override readonly name = "ApiError";

  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly status: number,
    readonly traceId: string,
    readonly details: FieldIssue[] = [],
    /** False for an answer that was not our envelope, such as a proxy's page. */
    readonly fromEnvelope = true,
    /** From the Retry-After header of a 429, in whole seconds; null when absent. */
    readonly retryAfterSeconds: number | null = null,
  ) {
    super(message);
  }
}

/** The request never got an answer: offline, refused, or timed out. */
export class NetworkError extends Error {
  override readonly name = "NetworkError";

  constructor(
    message: string,
    readonly traceId: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

/** The answer did not match the shared contract. A bug on one side, never user input. */
export class ContractError extends Error {
  override readonly name = "ContractError";

  constructor(
    message: string,
    readonly traceId: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

/**
 * The request was not sent. Since this page was given to its person, somebody
 * else has signed in at another tab of the browser, and it would have gone out
 * under their name.
 */
export class AnotherPersonError extends Error {
  override readonly name = "AnotherPersonError";

  constructor() {
    super("Not sent: this browser is signed in as somebody else now.");
  }
}

/**
 * True when the server itself says that nobody is signed in any more: a 401 or
 * a 403 in its own envelope. No answer at all, a fault, a proxy's page or "too
 * many requests" says nothing about the session, so nobody is signed out for it.
 */
export function endsSession(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    error.fromEnvelope &&
    (error.status === 401 || error.status === 403)
  );
}

/** How long to leave the server alone before the next try: the usual wait, or longer when it asked for longer. */
export function waitBeforeTrying(error: unknown, usualMs: number): number {
  const asked = error instanceof ApiError ? error.retryAfterSeconds : null;
  return Math.max(usualMs, (asked ?? 0) * 1000);
}

/** The trace id a person can quote, whatever the error type. */
export function traceIdOf(error: unknown): string | undefined {
  if (
    error instanceof ApiError ||
    error instanceof NetworkError ||
    error instanceof ContractError
  ) {
    return error.traceId;
  }
  return undefined;
}
