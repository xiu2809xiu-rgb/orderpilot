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
import {
  AnotherPersonError,
  ApiError,
  ContractError,
  endsSession,
  NetworkError,
} from "./errors";
import { readCookie as readDocumentCookie } from "./cookies";
import { oneTabAtATime, type Turn } from "./one-tab";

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

/** How a request leaves: `fetch`, or something that answers as it does. */
export type Send = (url: string, init: RequestInit) => Promise<Response>;

/** What one call may set for itself. */
export interface CallOptions {
  /** Extra request headers, such as a file name. They never replace the accept, content type, CSRF or request id headers, whatever their case. */
  headers?: Readonly<Record<string, string>>;
  /** For this call only: a large upload, or an answer from a model, needs longer than the client's default. */
  timeoutMs?: number;
  /** Another way to send this call, such as one that says how much of a file has left. */
  send?: Send;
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

/** What a file needs that the server makes while it sends it. */
export interface TakeOptions {
  /** The media type the answer must have, such as application/zip. Also sent as the Accept header. */
  mediaType: string;
  /** The download ends when more than this has come in. */
  maxBytes: number;
  signal?: AbortSignal;
  /** Gets each piece as it comes in. Something it throws ends the download, and is what the caller gets. */
  onPiece?: (piece: Uint8Array) => void;
  /** Asked once nothing more comes, because a download can break off in a way that nobody reports. */
  isWhole?: () => boolean;
  /** How long nothing may come, before the first piece as between two. */
  silenceMs?: number;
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
/** The web server in front of the API gives up after a minute without a byte, so nothing comes after that. */
const SILENCE_MS = 65_000;

/** How a renewal of the session came out. */
export type Renewal =
  | { outcome: "renewed" }
  /** The server said no: the session is over. */
  | { outcome: "ended"; error: unknown }
  /** No answer, or one that says nothing about the session, which stays as it was. */
  | { outcome: "failed"; error: unknown };

export interface ApiClientOptions {
  fetch?: typeof fetch;
  readCookie?: (name: string) => string | undefined;
  newRequestId?: () => string;
  /** The server refused to renew, and this is what it said: the session is over. */
  onSessionEnded?: (refusal: unknown) => void;
  /** The session was renewed, here or in another tab, so the store can take the new expiry. */
  onSessionRefreshed?: (session: Session) => void;
  /** Lets one tab at a time renew the session. A test gives its own. */
  takeTurns?: Turn;
  timeoutMs?: number;
}

type CallArgs<Req extends z.ZodType | null> = Req extends z.ZodType
  ? [body: z.input<Req>]
  : [];

// These never trigger a refresh, and are sent whoever is signed in: they are how a session starts or ends.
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
 * header, renews an expired access token once for all callers at the same time,
 * validates every answer with the shared zod schemas, and throws errors that
 * carry the trace id.
 *
 * All tabs of a browser share its cookies, so a request goes out as whoever
 * signed in last, at any of them. A request of a page that belongs to somebody
 * else is therefore not sent.
 */
export class ApiClient {
  readonly #fetch: typeof fetch;
  readonly #readCookie: (name: string) => string | undefined;
  readonly #newRequestId: () => string;
  readonly #options: ApiClientOptions;
  #sessionStarted = false;
  #sessionEnded = false;
  /** The CSRF token of the session this tab knows of. Another one in the cookie came by another tab. */
  #known: string | undefined;
  /** Whose page this is, by user id. It stays theirs when their session ends, until somebody else signs in. */
  #person: string | undefined;
  #refreshing: Promise<Renewal> | null = null;

  constructor(options: ApiClientOptions = {}) {
    this.#options = options;
    // Looked up at call time, so a test can swap the global.
    this.#fetch = options.fetch ?? ((...args) => globalThis.fetch(...args));
    this.#readCookie = options.readCookie ?? readDocumentCookie;
    this.#newRequestId = options.newRequestId ?? (() => crypto.randomUUID());
  }

  /** Call after a sign-in or a refresh worked, with the id of the person it is for. */
  markSessionStarted(
    person?: string,
    token = this.#readCookie(COOKIES.csrf),
  ): void {
    this.#sessionStarted = true;
    this.#sessionEnded = false;
    this.#known = token;
    this.#person = person;
  }

  /** Back to a fresh page load: nothing started, nothing ended. For tests. */
  reset(): void {
    this.#sessionStarted = false;
    this.#sessionEnded = false;
    this.#known = undefined;
    this.#person = undefined;
    this.#refreshing = null;
  }

  /** Call after a sign-out, or when nobody turns out to be signed in: the tab is nobody's. */
  markSessionEnded(): void {
    this.#stopRenewing();
    this.#known = undefined;
  }

  #stopRenewing(): void {
    this.#sessionStarted = false;
    this.#sessionEnded = true;
  }

  /**
   * True when a session was started here, or the readable CSRF cookie says one
   * exists (after a reload). With neither there is nothing to refresh, and once
   * a session has ended nothing is renewed until a new sign-in.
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

  /** Asks who is signed in, and knows them from then on. */
  me(): Promise<Session> {
    return this.#withRefresh(authRoutes.me, () => this.#askWho());
  }

  /**
   * The answer is about the cookies the question went out with. Should somebody
   * sign in at another tab before it is here, the cookies are not the ones kept
   * here any more, and the next request finds out.
   */
  async #askWho(): Promise<Session> {
    const token = this.#readCookie(COOKIES.csrf);
    const session = (await this.#send(authRoutes.me, undefined)).data;
    this.markSessionStarted(session.user.id, token);
    return session;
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
   * Fetches a file that the server makes while it sends it, such as an audit
   * pack. The request has a body and changes something, so it is a POST with
   * the CSRF token, and takes the same road as `call`. Nobody knows before how
   * long it takes or how large it gets, so only silence has a limit.
   *
   * Meanwhile the person may have signed out at another tab, or somebody else
   * in. Then nobody gets the file.
   */
  async take<Req extends z.ZodType>(
    route: { path: string; request: Req },
    body: z.input<Req>,
    options: TakeOptions,
  ): Promise<Blob> {
    const person = this.#person;
    const file = await this.#withRefresh(route, () =>
      this.#takeFile(route, body, options),
    );
    await this.#mustStillBeIn(person);
    return file;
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
    if (NO_REFRESH.has(route.path)) return run();
    const person = this.#person;
    if (this.#hasChangedSince(this.#known)) await this.#mustStillBe(person);
    const token = this.#readCookie(COOKIES.csrf);
    try {
      return await run();
    } catch (error) {
      if (!this.#shouldRefresh(error)) throw error;
      const renewal = await this.refresh(token);
      if (renewal.outcome === "ended") throw error;
      // The session still stands. What stopped this call is that the server
      // could not renew it, and that is worth another try.
      if (renewal.outcome === "failed") throw renewal.error;
      await this.#mustStillBe(person);
      return run();
    }
  }

  /**
   * Whether the cookies are those of another session than the one that came
   * with `token`. No cookie at all is not another session: nobody is signed in
   * then, and the server says so itself.
   */
  #hasChangedSince(token: string | undefined): boolean {
    const now = this.#readCookie(COOKIES.csrf);
    return token !== undefined && now !== undefined && now !== token;
  }

  /**
   * Lets a call go on for the person who made it, and for nobody else. When the
   * cookies are not the ones this tab knows, it asks first whose they are, and
   * again should they change while the answer is on its way.
   */
  async #mustStillBe(person: string | undefined): Promise<void> {
    while (this.#hasChangedSince(this.#known)) {
      const renewal = await this.refresh(this.#known);
      if (renewal.outcome !== "renewed") throw renewal.error;
    }
    if (person !== undefined && this.#person !== person) {
      throw new AnotherPersonError();
    }
  }

  /**
   * The same for what is here already. A sign-out at another tab counts too: no
   * request follows that the server could refuse.
   */
  async #mustStillBeIn(person: string | undefined): Promise<void> {
    if (
      this.#known !== undefined &&
      this.#readCookie(COOKIES.csrf) === undefined
    ) {
      const renewal = await this.refresh(this.#known);
      if (renewal.outcome !== "renewed") throw renewal.error;
    }
    await this.#mustStillBe(person);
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

  /**
   * Renews the session. Callers at the same time share one renewal, and so do
   * the tabs of one browser: `token` is the CSRF token the caller last knew,
   * and a different one in the cookie means the session was renewed since.
   *
   * Only the server's own "no" ends a session. Anything else leaves it as it
   * was, and the caller decides when to try again.
   */
  refresh(token = this.#readCookie(COOKIES.csrf)): Promise<Renewal> {
    const takeTurns = this.#options.takeTurns ?? oneTabAtATime;
    this.#refreshing ??= takeTurns(() => this.#renew(token)).finally(() => {
      this.#refreshing = null;
    });
    return this.#refreshing;
  }

  /**
   * For something that asks by itself and must be sure who it asks for. All
   * tabs of a browser share the cookies, so since this tab last heard who is
   * signed in, another one may have renewed the session, or signed somebody
   * else in. Then it asks, and `onSessionRefreshed` tells the app. False when
   * there was no answer, or nobody is signed in any more.
   */
  async catchUp(): Promise<boolean> {
    const now = this.#readCookie(COOKIES.csrf);
    if (this.#known === undefined || this.#known === now) return true;
    // That it is over is known here, and nobody has signed in since.
    if (this.#sessionEnded && now === undefined) return false;
    return (await this.refresh(this.#known)).outcome === "renewed";
  }

  async #renew(token: string | undefined): Promise<Renewal> {
    try {
      const session = await this.#renewedSession(token);
      this.#options.onSessionRefreshed?.(session);
      return { outcome: "renewed" };
    } catch (error) {
      if (!endsSession(error)) return { outcome: "failed", error };
      // The page stays open under its sign-in dialog, so the client still knows
      // whose it is and by which session: somebody may sign in at another tab.
      this.#stopRenewing();
      this.#options.onSessionEnded?.(error);
      return { outcome: "ended", error };
    }
  }

  async #renewedSession(token: string | undefined): Promise<Session> {
    if (this.#hasChangedSince(token)) {
      // Renewed while this caller waited. Who is signed in is one question
      // away, and no refresh token is spent on it.
      try {
        return await this.#askWho();
      } catch (error) {
        // That one is over already: the refresh token beside it is still unused.
        if (!endsSession(error)) throw error;
      }
    }
    const session = (await this.#send(authRoutes.refresh, undefined)).data;
    this.markSessionStarted(session.user.id);
    return session;
  }

  #shouldRefresh(error: unknown): boolean {
    return (
      error instanceof ApiError && error.status === 401 && this.hasSession()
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
      // The token of the session this tab knows. Should the cookies change after
      // all as the request goes out, they do not match it, and the server refuses.
      const token =
        (NO_REFRESH.has(route.path) ? undefined : this.#known) ??
        this.#readCookie(COOKIES.csrf);
      if (token) headers[HEADERS.csrf] = token;
    }

    const send = options.send ?? this.#fetch;
    let response: Response;
    try {
      response = await send(route.absolute ? route.path : apiPath(route.path), {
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
      });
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

  async #takeFile(
    route: { path: string; request: z.ZodType },
    body: unknown,
    options: TakeOptions,
  ): Promise<Blob> {
    const silence = silenceAfter(options.silenceMs ?? SILENCE_MS);
    try {
      const { response, traceId } = await this.#fetchWith(
        {
          ...route,
          method: "POST",
          csrf: true,
          signal: AbortSignal.any([
            silence.signal,
            ...(options.signal ? [options.signal] : []),
          ]),
        },
        body,
        { timeoutMs: null },
        options.mediaType,
      );
      if (!response.ok) throw await refusalOf(response, traceId);
      const type = (response.headers.get("Content-Type") ?? "").toLowerCase();
      if (!type.startsWith(options.mediaType) || response.body === null) {
        discard(response);
        throw new ContractError(
          "The answer is not the kind of file that was asked for.",
          traceId,
        );
      }
      const reader = response.body.getReader();
      const pieces: Uint8Array<ArrayBuffer>[] = [];
      let size = 0;
      for (;;) {
        silence.heard();
        const piece = await reader.read().catch((cause: unknown) => {
          throw new NetworkError("The file did not arrive.", traceId, {
            cause,
          });
        });
        if (piece.done) {
          if (options.isWhole?.() === false) {
            throw new NetworkError("The file broke off.", traceId);
          }
          return new Blob(pieces, { type: options.mediaType });
        }
        size += piece.value.byteLength;
        try {
          if (size > options.maxBytes) {
            throw new ContractError(
              "The file is larger than allowed.",
              traceId,
            );
          }
          options.onPiece?.(piece.value);
        } catch (error) {
          // Tells the server that nobody takes the rest. Not awaited: a cancel can wait on what never ends.
          reader.cancel().catch(() => undefined);
          throw error;
        }
        pieces.push(piece.value);
      }
    } finally {
      silence.stop();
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

/** A time limit that starts again with each sign of life. */
function silenceAfter(limitMs: number) {
  const over = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const heard = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      over.abort(new DOMException("Nothing came any more.", "TimeoutError"));
    }, limitMs);
  };
  heard();
  return {
    signal: over.signal,
    heard,
    stop: () => {
      clearTimeout(timer);
    },
  };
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
