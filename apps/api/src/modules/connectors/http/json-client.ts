import { Logger } from "@nestjs/common";
import { trace, type Span } from "@opentelemetry/api";
import { z } from "zod";
import {
  BodyTimeoutError,
  BodyTooLargeError,
  readBoundedBody,
} from "../../../common/read-bounded-body.js";
import { isPlainHttpUrl } from "../../../config/url-rules.js";
import { describeIssues } from "../domain/describe-issues.js";
import {
  DEFAULT_RETRY_OPTIONS,
  RetryPolicy,
  type Outcome,
} from "../domain/retry-policy.js";
import { ConnectorError } from "../domain/system-connector.js";
import type { ConnectorRuntime, OperationBudget } from "./connector-runtime.js";

/** What the client says about itself: fixed phrases and a reason, never a URL, an id or an answer's text. */
export interface ConnectorLog {
  warn(message: string): void;
}

export const nestConnectorLog: ConnectorLog = (() => {
  const logger = new Logger("Connector");
  return {
    warn: (message: string) => {
      logger.warn(message);
    },
  };
})();

export interface JsonClientOptions {
  /** For the span, so a trace says which connector made the call. */
  readonly connectorId: string;
  /** One attempt, connect to last byte. */
  readonly timeoutMs: number;
  readonly maxAttempts: number;
  readonly maxBodyBytes: number;
}

/** 5 MiB: a page of 100 rows is a few KB, so this is generous and still bounded. */
export const DEFAULT_MAX_BODY_BYTES = 5 * 1024 * 1024;

type Headers = Readonly<Record<string, string>>;

interface Call<T> {
  readonly method: "GET" | "POST";
  readonly url: string;
  readonly headers: Headers;
  readonly body?: string;
  /** Null for an answer with no body (a 204): nothing is read or parsed. */
  readonly schema: z.ZodType<T> | null;
  readonly budget: OperationBudget;
  readonly onUnauthorized?: () => Promise<Headers | null>;
  /**
   * A write: one attempt whatever the budget says, because a retried write may
   * be applied twice. Only a 401 reissues, since it was refused before it did anything.
   */
  readonly singleAttempt?: boolean;
  /** Keep the other system's error code from a 4xx answer (never its message). */
  readonly readErrorCode?: boolean;
  /** The token endpoint answers a refused client with 400 or 401: both are `auth`. */
  readonly refusalIsAuth: readonly number[];
}

type Attempt<T> =
  | { readonly ok: true; readonly value: T }
  | {
      readonly ok: false;
      readonly outcome: Outcome;
      readonly error: ConnectorError;
    };

const RETRIED: ReadonlySet<number> = new Set([408, 429, 500, 502, 503, 504]);

const noop = (): void => undefined;

/** A code is a short word: anything longer or stranger is not kept, so a message cannot ride in it. */
const errorBodySchema = z.object({
  error: z.object({ code: z.string().regex(/^[A-Za-z0-9_.]{1,64}$/u) }),
});

/**
 * A gateway over `fetch` for JSON APIs. It owns what every call needs and no
 * caller should repeat: a time limit for connect, headers and body together, a
 * bounded body, no redirects, a retry policy over the operation's shared
 * deadline, and one span. It knows nothing of Business Central.
 */
export class JsonHttpClient {
  private readonly tracer = trace.getTracer("orderpilot.connectors");

  constructor(
    private readonly runtime: ConnectorRuntime,
    private readonly options: JsonClientOptions,
    private readonly log: ConnectorLog = nestConnectorLog,
  ) {}

  /** An operation may ask for fewer attempts than the client's own, never more. */
  private policyFor(budget: OperationBudget): RetryPolicy {
    const asked = budget.limits.maxAttempts ?? this.options.maxAttempts;
    return new RetryPolicy(
      {
        maxAttempts: Math.min(asked, this.options.maxAttempts),
        ...DEFAULT_RETRY_OPTIONS,
      },
      () => this.runtime.random(),
    );
  }

  getJson<T>(
    url: string,
    o: {
      headers: Headers;
      schema: z.ZodType<T>;
      budget: OperationBudget;
      onUnauthorized?: () => Promise<Headers | null>;
    },
  ): Promise<T> {
    return this.call({
      method: "GET",
      url,
      headers: o.headers,
      schema: o.schema,
      budget: o.budget,
      refusalIsAuth: [],
      ...(o.onUnauthorized === undefined
        ? {}
        : { onUnauthorized: o.onUnauthorized }),
    });
  }

  /**
   * The token endpoint only. It is the one POST that is retried: asking for a
   * token changes nothing on the server. A 400 or 401 there means the client
   * was refused, which a retry cannot fix.
   */
  postForm<T>(
    url: string,
    form: URLSearchParams,
    o: { schema: z.ZodType<T>; budget: OperationBudget },
  ): Promise<T> {
    return this.call({
      method: "POST",
      url,
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
      schema: o.schema,
      budget: o.budget,
      refusalIsAuth: [400, 401],
    });
  }

  /**
   * A write. It makes one attempt: a 5xx, a timeout and a network error are
   * thrown as they are, because the system may have applied the request. The one
   * exception is a 401, which gets one fresh sign-in. A 4xx answer's error code
   * is kept on the error, and its message never is.
   */
  sendJson<T>(
    method: "POST",
    url: string,
    body: unknown,
    o: {
      headers: Headers;
      schema: z.ZodType<T> | null;
      budget: OperationBudget;
      onUnauthorized?: () => Promise<Headers | null>;
    },
  ): Promise<T> {
    return this.call({
      method,
      url,
      headers: { "Content-Type": "application/json", ...o.headers },
      body: JSON.stringify(body),
      schema: o.schema,
      budget: o.budget,
      refusalIsAuth: [],
      singleAttempt: true,
      readErrorCode: true,
      ...(o.onUnauthorized === undefined
        ? {}
        : { onUnauthorized: o.onUnauthorized }),
    });
  }

  private async call<T>(call: Call<T>): Promise<T> {
    const span = this.tracer.startSpan("connector.http");
    span.setAttribute("connector.id", this.options.connectorId);
    let attempts = 0;
    try {
      if (!isPlainHttpUrl(call.url)) {
        throw new ConnectorError("bad-shape", false, undefined, "url: invalid");
      }
      let headers = call.headers;
      let reauthenticated = false;
      for (;;) {
        if (call.budget.remainingMs() <= 0) {
          throw new ConnectorError("timeout", false, undefined, "deadline");
        }
        attempts += 1;
        const result = await this.attempt(call, headers, span);
        if (result.ok) return result.value;
        const { outcome } = result;
        if (outcome.kind === "status" && outcome.status === 401) {
          // A 401 gets one fresh sign-in, which is not one of the attempts.
          if (reauthenticated || call.onUnauthorized === undefined) {
            throw new ConnectorError("auth", false);
          }
          reauthenticated = true;
          const fresh = await call.onUnauthorized();
          if (fresh === null) throw new ConnectorError("auth", false);
          headers = fresh;
          attempts -= 1;
          continue;
        }
        if (call.singleAttempt === true) throw result.error;
        if (outcome.kind === "status" && outcome.status === 429) {
          call.budget.gate.reduceToOne();
        }
        const decision = this.policyFor(call.budget).decide({
          attempt: attempts,
          outcome,
          retryable: result.error.retryable,
          now: this.runtime.clock.now(),
          remainingMs: call.budget.remainingMs(),
        });
        if (!decision.retry) throw result.error;
        this.log.warn(
          `Connector call will be retried: reason=${result.error.reason} attempts=${String(attempts)}`,
        );
        await this.runtime.sleep(decision.delayMs);
      }
    } catch (error) {
      if (error instanceof ConnectorError) {
        this.log.warn(
          `Connector call failed: reason=${error.reason} attempts=${String(attempts)}${
            error.diagnostic === null ? "" : ` detail=${error.diagnostic}`
          }`,
        );
      }
      throw error;
    } finally {
      span.setAttribute("connector.attempts", attempts);
      span.end();
    }
  }

  private async attempt<T>(
    call: Call<T>,
    headers: Headers,
    span: Span,
  ): Promise<Attempt<T>> {
    const limitMs = Math.max(
      1,
      Math.min(
        this.options.timeoutMs,
        call.budget.limits.attemptTimeoutMs ?? Infinity,
        call.budget.remainingMs(),
      ),
    );
    const startedAt = performance.now();
    const controller = new AbortController();
    const signal = AbortSignal.any([
      AbortSignal.timeout(limitMs),
      controller.signal,
    ]);
    let response: Response;
    try {
      response = await this.runtime.fetch(call.url, {
        method: call.method,
        headers: { Accept: "application/json", ...headers },
        ...(call.body === undefined ? {} : { body: call.body }),
        redirect: "manual",
        signal,
      });
    } catch {
      return signal.aborted ? failure("timeout") : failure("network");
    }
    span.setAttribute("http.response.status_code", response.status);
    if (response.status >= 300 && response.status < 400) {
      cancelBody(response);
      return {
        ok: false,
        outcome: { kind: "status", status: response.status, retryAfter: null },
        error: new ConnectorError(
          "bad-status",
          false,
          undefined,
          `status: ${String(response.status)}`,
        ),
      };
    }
    if (!response.ok) {
      const { status } = response;
      const remoteCode =
        call.readErrorCode === true && status >= 400 && status < 500
          ? await this.errorCodeOf(response, limitMs, startedAt)
          : undefined;
      if (remoteCode === undefined) cancelBody(response);
      return {
        ok: false,
        outcome: {
          kind: "status",
          status,
          retryAfter: response.headers.get("retry-after"),
        },
        error: call.refusalIsAuth.includes(status)
          ? new ConnectorError("auth", false)
          : new ConnectorError(
              "bad-status",
              RETRIED.has(status),
              undefined,
              // A status is not sensitive, and the caller needs it to tell a 404 from the rest.
              `status: ${String(status)}`,
              remoteCode ?? undefined,
            ),
      };
    }
    try {
      const remaining = Math.max(1, limitMs - (performance.now() - startedAt));
      const text = await this.readBody(response, remaining);
      return {
        ok: true,
        value:
          call.schema === null
            ? (undefined as T)
            : parseBody(text, call.schema),
      };
    } catch (error) {
      // Asked before our own abort below, which would make every case look like a timeout.
      const timedOut = signal.aborted;
      // The reader gave up: close the socket instead of leaving it half-read.
      controller.abort();
      cancelBody(response);
      if (error instanceof ConnectorError) return failureOf(error);
      if (error instanceof BodyTooLargeError) {
        return failureOf(
          new ConnectorError("bad-shape", false, undefined, "body: too-large"),
        );
      }
      if (error instanceof BodyTimeoutError || timedOut) {
        return failure("timeout");
      }
      // Cut off, or anything else that broke the stream: the path, not the answer.
      return failure("network");
    }
  }

  /** The `error.code` of a refused write, or null. Bounded and never thrown: a failure only means no code. */
  private async errorCodeOf(
    response: Response,
    limitMs: number,
    startedAt: number,
  ): Promise<string | null> {
    try {
      const stream = response.body;
      if (stream === null) return null;
      const bytes = await readBoundedBody(stream, {
        maxBytes: 16 * 1024,
        timeoutMs: Math.max(1, limitMs - (performance.now() - startedAt)),
      });
      const parsed = errorBodySchema.safeParse(
        JSON.parse(bytes.toString("utf8")),
      );
      return parsed.success ? parsed.data.error.code : null;
    } catch {
      cancelBody(response);
      return null;
    }
  }

  private async readBody(
    response: Response,
    timeoutMs: number,
  ): Promise<string> {
    const stream = response.body;
    if (stream === null) return "";
    const declared = Number(response.headers.get("content-length"));
    const compressed = response.headers.has("content-encoding");
    const bytes = await readBoundedBody(stream, {
      maxBytes: this.options.maxBodyBytes,
      timeoutMs,
      ...(Number.isInteger(declared) && declared >= 0 && !compressed
        ? { declaredLength: declared }
        : {}),
    });
    return bytes.toString("utf8");
  }
}

function failure(reason: "timeout" | "network"): Attempt<never> {
  return failureOf(new ConnectorError(reason, true));
}

function failureOf(error: ConnectorError): Attempt<never> {
  const outcome: Outcome =
    error.reason === "timeout" ? { kind: "timeout" } : { kind: "network" };
  // A shape or a size problem is the answer, not the path: it is not retried.
  return {
    ok: false,
    outcome,
    error,
  };
}

/** A failed answer's body is never read: only released, so the socket is free. */
function cancelBody(response: Response): void {
  try {
    response.body?.cancel().catch(noop);
  } catch {
    // The stream may already be locked or closed: there is nothing left to release.
  }
}

function parseBody<T>(text: string, schema: z.ZodType<T>): T {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new ConnectorError("bad-shape", false, undefined, "body: not-json");
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    throw new ConnectorError(
      "bad-shape",
      false,
      undefined,
      describeIssues(parsed.error),
    );
  }
  return parsed.data;
}
