import {
  COOKIES,
  ERROR_HTTP_STATUS,
  HEADERS,
  TWO_STEP_VERIFY_PATH,
  apiPath,
  authRoutes,
  errorEnvelopeSchema,
  type ErrorCode,
  type Session,
} from "@orderpilot/shared";
import { z } from "zod";
import { ApiError, ContractError, NetworkError } from "./errors";
import { readCookie as readDocumentCookie } from "./cookies";

/** The shape of a route in `@orderpilot/shared` (authRoutes and the routes to come). */
export interface RouteLike<
  Req extends z.ZodType | null,
  Res extends z.ZodType,
> {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  /** True when `path` is already the full URL (a generated hook has it). */
  absolute?: boolean;
  /** Cancels the call (TanStack Query passes one when a query is dropped). */
  signal?: AbortSignal;
  csrf: boolean;
  request: Req;
  response: Res;
  /** Set when the body is raw bytes, such as a picture: the one content type the route takes. */
  rawContentType?: string;
}

/** The headers the client sets itself, in lower case: a caller's version of them is dropped. */
const FIXED_HEADERS: ReadonlySet<string> = new Set([
  "accept",
  "content-type",
  HEADERS.requestId.toLowerCase(),
  HEADERS.csrf.toLowerCase(),
]);

/** What one call may set for itself. */
export interface CallOptions {
  /** Extra request headers, such as a file name. They never replace the accept, content type, CSRF or request id headers, whatever their case. */
  headers?: Readonly<Record<string, string>>;
  /** For this call only: a large upload, or an answer from a model, needs longer than the client's default. */
  timeoutMs?: number;
}

/** What a binary download needs to know: what it must be, and how big it may be. */
export interface DownloadOptions {
  /** The media type the answer must have, such as application/pdf. Also sent as the Accept header. */
  mediaType: string;
  /** Larger than this is refused: by Content-Length before the body is read, and by the body after. */
  maxBytes: number;
  /** Cancels the call (TanStack Query passes one when a query is dropped). */
  signal?: AbortSignal;
  /** Defaults to a minute: a file is bigger than a JSON answer, as an upload is. */
  timeoutMs?: number;
}

/** What an answer that stays open needs. */
export interface StreamOptions {
  /** The media type the answer must have, such as text/event-stream. */
  mediaType: string;
  /** Ends the answer, too: nothing else does. */
  signal: AbortSignal;
}

/** What `#fetchWith` needs of a route: the JSON routes and a download both fit. */
type WireRoute = Pick<
  RouteLike<z.ZodType | null, z.ZodType>,
  | "method"
  | "path"
  | "absolute"
  | "signal"
  | "csrf"
  | "request"
  | "rawContentType"
>;

const DEFAULT_TIMEOUT_MS = 15_000;
const DOWNLOAD_TIMEOUT_MS = 60_000;

export interface ApiClientOptions {
  fetch?: typeof fetch;
  readCookie?: (name: string) => string | undefined;
  newRequestId?: () => string;
  /** The refresh failed: the session is over. */
  onSessionEnded?: () => void;
  /** A refresh worked, so the store can take the new expiry. */
  onSessionRefreshed?: (session: Session) => void;
  timeoutMs?: number;
}

type CallArgs<Req extends z.ZodType | null> = Req extends z.ZodType
  ? [body: z.input<Req>]
  : [];

// These never trigger a refresh: they are how a session starts or ends.
const NO_REFRESH = new Set<string>([
  authRoutes.options.path,
  authRoutes.demoLogin.path,
  authRoutes.login.path,
  authRoutes.refresh.path,
  authRoutes.logout.path,
  // A wrong code or an ended challenge is a 401 that must never be resent.
  TWO_STEP_VERIFY_PATH,
]);

const STATUS_TO_CODE: Record<number, ErrorCode> = Object.fromEntries(
  Object.entries(ERROR_HTTP_STATUS)
    .reverse()
    .map(([code, status]) => [status, code as ErrorCode]),
);

/**
 * The one way the web app talks to the API. It copies the CSRF cookie into the
 * header, refreshes an expired access token once for all callers at the same
 * time, validates every answer with the shared zod schemas, and throws errors
 * that carry the trace id.
 */
export class ApiClient {
  readonly #fetch: typeof fetch;
  readonly #readCookie: (name: string) => string | undefined;
  readonly #newRequestId: () => string;
  readonly #options: ApiClientOptions;
  #sessionStarted = false;
  #sessionEnded = false;
  #refreshing: Promise<boolean> | null = null;

  constructor(options: ApiClientOptions = {}) {
    this.#options = options;
    // Looked up at call time, so a test can swap the global.
    this.#fetch = options.fetch ?? ((...args) => globalThis.fetch(...args));
    this.#readCookie = options.readCookie ?? readDocumentCookie;
    this.#newRequestId = options.newRequestId ?? (() => crypto.randomUUID());
  }

  /** Call after a sign-in, `me` or refresh worked. */
  markSessionStarted(): void {
    this.#sessionStarted = true;
    this.#sessionEnded = false;
  }

  /** Back to a fresh page load: nothing started, nothing ended. For tests. */
  reset(): void {
    this.#sessionStarted = false;
    this.#sessionEnded = false;
    this.#refreshing = null;
  }

  /** Call after sign-out or when the session ended. */
  markSessionEnded(): void {
    this.#sessionStarted = false;
    this.#sessionEnded = true;
  }

  /**
   * True when a session was started here, or the readable CSRF cookie says one
   * exists (after a reload). With neither there is nothing to refresh, and once
   * a session has ended nothing is tried until a new sign-in.
   */
  hasSession(): boolean {
    if (this.#sessionEnded) return false;
    return this.#sessionStarted || this.#readCookie(COOKIES.csrf) !== undefined;
  }

  call<Req extends z.ZodType | null, Res extends z.ZodType>(
    route: RouteLike<Req, Res>,
    ...args: CallArgs<Req>
  ): Promise<z.output<Res>> {
    return this.#callWith(route, args[0]);
  }

  /**
   * Sends raw bytes as the body, with the content type the route names. It
   * takes the same road as `call`: the same blob goes again after a refresh,
   * with the same options.
   */
  upload<Res extends z.ZodType>(
    route: RouteLike<null, Res> & { rawContentType: string },
    body: Blob,
    options: CallOptions = {},
  ): Promise<z.output<Res>> {
    return this.#callWith(route, body, options);
  }

  /**
   * Fetches a file as bytes, such as a stored PDF. It takes the same road as
   * `call`: the request id, no CSRF header on a GET, and one refresh and one
   * retry after a 401. A failure comes back as the typed error with its trace
   * id. A 2xx answer must have the media type asked for, so that a proxy's page
   * never reaches a file reader, and must fit in `maxBytes`.
   */
  download(path: string, options: DownloadOptions): Promise<ArrayBuffer> {
    const route: WireRoute = {
      method: "GET",
      path,
      absolute: true,
      signal: options.signal,
      csrf: false,
      request: null,
    };
    return this.#withRefresh(route, () => this.#fetchBytes(route, options));
  }

  /**
   * Opens an answer that stays open, such as the live updates, and hands over
   * its body once the headers are in. It takes the same road as `call`: one
   * refresh and one retry after a 401, and the typed error for a refusal. The
   * time limit is for the headers alone.
   */
  stream(
    path: string,
    options: StreamOptions,
  ): Promise<ReadableStream<Uint8Array>> {
    const route = { path };
    return this.#withRefresh(route, () => this.#openStream(path, options));
  }

  #callWith<Req extends z.ZodType | null, Res extends z.ZodType>(
    route: RouteLike<Req, Res>,
    body: unknown,
    options: CallOptions = {},
  ): Promise<z.output<Res>> {
    return this.#withRefresh(route, () => this.#send(route, body, options));
  }

  async #withRefresh<T>(
    route: { path: string },
    run: () => Promise<T>,
  ): Promise<T> {
    try {
      return await run();
    } catch (error) {
      if (!this.#shouldRefresh(route, error)) throw error;
      if (!(await this.refresh())) throw error;
      return run();
    }
  }

  /**
   * A call by URL, for generated hooks (src/lib/api/mutator.ts). It takes the
   * same road as `call`: CSRF, refresh, request id, typed errors. The answer
   * is typed by the OpenAPI document and is not parsed again.
   */
  request<T>(options: {
    method: RouteLike<z.ZodType, z.ZodType>["method"];
    url: string;
    body?: unknown;
    signal?: AbortSignal;
    timeoutMs?: number;
  }): Promise<T> {
    const route = {
      method: options.method,
      path: options.url,
      absolute: true,
      signal: options.signal,
      csrf: options.method !== "GET",
      request: options.body === undefined ? null : z.unknown(),
      response: z.unknown(),
    };
    return this.#callWith(route, options.body, {
      timeoutMs: options.timeoutMs,
    }) as Promise<T>;
  }

  /** Refreshes the session. Callers at the same time share one request. */
  refresh(): Promise<boolean> {
    this.#refreshing ??= this.#send(authRoutes.refresh, undefined)
      .then((response) => {
        this.markSessionStarted();
        this.#options.onSessionRefreshed?.(response.data);
        return true;
      })
      .catch(() => {
        this.markSessionEnded();
        this.#options.onSessionEnded?.();
        return false;
      })
      .finally(() => {
        this.#refreshing = null;
      });
    return this.#refreshing;
  }

  #shouldRefresh(route: { path: string }, error: unknown): boolean {
    return (
      error instanceof ApiError &&
      error.status === 401 &&
      !NO_REFRESH.has(route.path) &&
      this.hasSession()
    );
  }

  /** Sends one request and returns the response before its body is read. */
  async #fetchWith(
    route: WireRoute,
    body: unknown,
    /** Null for no limit here: the caller keeps one of its own. */
    options: Omit<CallOptions, "timeoutMs"> & { timeoutMs?: number | null },
    accept: string,
  ): Promise<{ response: Response; traceId: string }> {
    const requestId = this.#newRequestId();
    const headers: Record<string, string> = {
      // Fetch joins two names that differ only in case, so a caller's own copy of a fixed name is dropped, in any case.
      ...Object.fromEntries(
        Object.entries(options.headers ?? {}).filter(
          ([name]) => !FIXED_HEADERS.has(name.toLowerCase()),
        ),
      ),
      Accept: accept,
      [HEADERS.requestId]: requestId,
    };
    let payload: string | Blob | undefined;
    if (route.request) {
      const parsed = route.request.safeParse(body);
      if (!parsed.success) {
        throw new ContractError(
          "The request does not match the contract.",
          requestId,
          { cause: parsed.error },
        );
      }
      headers["Content-Type"] = "application/json";
      payload = JSON.stringify(parsed.data);
    } else if (route.rawContentType && body instanceof Blob) {
      headers["Content-Type"] = route.rawContentType;
      payload = body;
    }
    if (route.csrf || route.method !== "GET") {
      const token = this.#readCookie(COOKIES.csrf);
      if (token) headers[HEADERS.csrf] = token;
    }

    let response: Response;
    try {
      response = await this.#fetch(
        route.absolute ? route.path : apiPath(route.path),
        {
          method: route.method,
          headers,
          body: payload,
          credentials: "same-origin",
          signal: AbortSignal.any([
            ...(options.timeoutMs === null
              ? []
              : [
                  AbortSignal.timeout(
                    options.timeoutMs ??
                      this.#options.timeoutMs ??
                      DEFAULT_TIMEOUT_MS,
                  ),
                ]),
            ...(route.signal ? [route.signal] : []),
          ]),
        },
      );
    } catch (cause) {
      throw new NetworkError("The API did not answer.", requestId, { cause });
    }

    const traceId = response.headers.get(HEADERS.requestId) ?? requestId;
    return { response, traceId };
  }

  async #send<Req extends z.ZodType | null, Res extends z.ZodType>(
    route: RouteLike<Req, Res>,
    body: unknown,
    options: CallOptions = {},
  ): Promise<z.output<Res>> {
    const { response, traceId } = await this.#fetchWith(
      route,
      body,
      options,
      "application/json",
    );
    const text = await response.text();
    const json: unknown = parseJson(text);

    if (!response.ok) {
      throw toApiError(
        response.status,
        json,
        traceId,
        retryAfterOf(response.headers.get("Retry-After")),
      );
    }

    const result = route.response.safeParse(json);
    if (!result.success) {
      throw new ContractError(
        "The answer does not match the contract.",
        traceId,
        { cause: result.error },
      );
    }
    return result.data;
  }

  async #openStream(
    path: string,
    options: StreamOptions,
  ): Promise<ReadableStream<Uint8Array>> {
    const late = new AbortController();
    const timer = setTimeout(() => {
      late.abort();
    }, this.#options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    try {
      const { response, traceId } = await this.#fetchWith(
        {
          method: "GET",
          path,
          signal: AbortSignal.any([options.signal, late.signal]),
          csrf: false,
          request: null,
        },
        undefined,
        { timeoutMs: null },
        options.mediaType,
      );
      if (!response.ok) throw await refusalOf(response, traceId);
      // A proxy's page or a cached file would never say anything that can be read here.
      const type = (response.headers.get("Content-Type") ?? "").toLowerCase();
      if (!type.startsWith(options.mediaType) || response.body === null) {
        discard(response);
        throw new ContractError(
          "The answer is not the stream that was asked for.",
          traceId,
        );
      }
      return response.body;
    } finally {
      clearTimeout(timer);
    }
  }

  async #fetchBytes(
    route: WireRoute,
    options: DownloadOptions,
  ): Promise<ArrayBuffer> {
    const { response, traceId } = await this.#fetchWith(
      route,
      undefined,
      { timeoutMs: options.timeoutMs ?? DOWNLOAD_TIMEOUT_MS },
      options.mediaType,
    );
    // The status first: a failure is the JSON envelope, and a success is not read until its headers are checked.
    if (!response.ok) throw await refusalOf(response, traceId);
    const type = (response.headers.get("Content-Type") ?? "").toLowerCase();
    if (!type.startsWith(options.mediaType)) {
      discard(response);
      throw new ContractError(
        "The answer is not the kind of file that was asked for.",
        traceId,
      );
    }
    const declared = response.headers.get("Content-Length");
    if (declared !== null && Number(declared) > options.maxBytes) {
      discard(response);
      throw new ContractError("The file is larger than allowed.", traceId);
    }
    let bytes: ArrayBuffer;
    try {
      bytes = await response.arrayBuffer();
    } catch (cause) {
      throw new NetworkError("The file did not arrive.", traceId, { cause });
    }
    if (bytes.byteLength > options.maxBytes) {
      throw new ContractError("The file is larger than allowed.", traceId);
    }
    return bytes;
  }
}

/** The typed error of an answer that is not ok and has not been read yet. */
async function refusalOf(
  response: Response,
  traceId: string,
): Promise<ApiError> {
  return toApiError(
    response.status,
    parseJson(await response.text()),
    traceId,
    retryAfterOf(response.headers.get("Retry-After")),
  );
}

/** Tells the server the body is not wanted. Not awaited: a cancel can wait on a stream that never ends. */
function discard(response: Response): void {
  response.body?.cancel().catch(() => undefined);
}

function parseJson(text: string): unknown {
  if (text === "") return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** Whole seconds from a Retry-After header; a date or anything else is not used. */
function retryAfterOf(header: string | null): number | null {
  if (header === null || !/^\d{1,9}$/.test(header.trim())) return null;
  return Number(header.trim());
}

function toApiError(
  status: number,
  json: unknown,
  traceId: string,
  retryAfterSeconds: number | null,
): ApiError {
  const envelope = errorEnvelopeSchema.safeParse(json);
  if (envelope.success) {
    const { code, message, details } = envelope.data.error;
    return new ApiError(
      code,
      message,
      status,
      envelope.data.error.traceId,
      details ?? [],
      true,
      retryAfterSeconds,
    );
  }
  // Not our envelope (a proxy page, say): keep the status and the trace id.
  const code = STATUS_TO_CODE[status] ?? "INTERNAL_ERROR";
  return new ApiError(code, "Unexpected response.", status, traceId, [], false);
}
