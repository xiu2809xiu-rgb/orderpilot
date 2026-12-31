import {
  AUDIT_PACKS_PATH,
  auditPackScopeSchema,
  authRoutes,
  DOCUMENT_FILE_MEDIA_TYPE,
  DOCUMENT_LIMITS,
  documentFilePath,
  HEADERS,
  pictureRoutes,
} from "@orderpilot/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fileInPieces } from "@/test/fileInPieces";
import { errorBody, sessionFor } from "@/test/fixtures";
import { must } from "@/test/must";
import { ApiClient, type ApiClientOptions } from "./client";
import {
  AnotherPersonError,
  ApiError,
  ContractError,
  NetworkError,
  traceIdOf,
} from "./errors";

function reply(status: number, body: unknown, headers: HeadersInit = {}) {
  return new Response(JSON.stringify(body), { status, headers });
}

function setup(
  responses: (() => Response | Promise<Response>)[],
  cookies: Record<string, string> = {},
  options: ApiClientOptions = {},
) {
  const queue = [...responses];
  const fetchMock = vi.fn(() => {
    const next = queue.shift();
    if (!next) throw new Error("unexpected extra request");
    return Promise.resolve(next());
  });
  const onSessionEnded = vi.fn();
  const onSessionRefreshed = vi.fn();
  const client = new ApiClient({
    fetch: fetchMock as unknown as typeof fetch,
    readCookie: (name) => cookies[name],
    newRequestId: () => "req-1",
    onSessionEnded,
    onSessionRefreshed,
    ...options,
  });
  return { client, fetchMock, onSessionEnded, onSessionRefreshed };
}

/** The addresses that were asked, without the part they share. */
function asked(fetchMock: ReturnType<typeof vi.fn>) {
  return (fetchMock.mock.calls as unknown as [string][]).map(([url]) =>
    url.replace("/api/v1", ""),
  );
}

function sentHeaders(fetchMock: ReturnType<typeof vi.fn>, call = 0) {
  const calls = fetchMock.mock.calls as unknown as [string, RequestInit][];
  return calls[call]?.[1].headers as Record<string, string>;
}

const session = sessionFor("SUPPORT");

describe("ApiClient requests", () => {
  it("sends the request id and no CSRF header on a GET", async () => {
    const { client, fetchMock } = setup([() => reply(200, { data: session })], {
      op_csrf: "tok",
    });
    await client.call(authRoutes.me);
    const headers = sentHeaders(fetchMock);
    expect(headers[HEADERS.requestId]).toBe("req-1");
    expect(headers[HEADERS.csrf]).toBeUndefined();
  });

  it("copies the readable CSRF cookie into the header on a POST", async () => {
    const { client, fetchMock } = setup(
      [() => reply(200, { data: { ok: true } })],
      { op_csrf: "tok-123" },
    );
    await client.call(authRoutes.logout);
    expect(sentHeaders(fetchMock)[HEADERS.csrf]).toBe("tok-123");
  });

  it("validates the request body against the shared schema", async () => {
    const { client, fetchMock } = setup([]);
    await expect(
      // @ts-expect-error the role is not one of the nine
      client.call(authRoutes.demoLogin, { role: "CEO" }),
    ).rejects.toBeInstanceOf(ContractError);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("ApiClient answers", () => {
  it("returns an answer that matches the contract", async () => {
    const { client } = setup([() => reply(200, { data: session })]);
    const result = await client.call(authRoutes.me);
    expect(result.data.user.role).toBe("SUPPORT");
  });

  it("throws a ContractError, with the trace id, for a wrong shape", async () => {
    const { client } = setup([
      () => reply(200, { data: { user: 1 } }, { [HEADERS.requestId]: "srv-9" }),
    ]);
    const error = await client.call(authRoutes.me).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ContractError);
    expect(traceIdOf(error)).toBe("srv-9");
  });

  it("turns the error envelope into an ApiError carrying the trace id", async () => {
    const { client } = setup([
      () => reply(401, errorBody("INVALID_CREDENTIALS", "trace-77")),
    ]);
    const error = await client
      .call(authRoutes.login, { email: "a@example.test", password: "x" })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      code: "INVALID_CREDENTIALS",
      status: 401,
      traceId: "trace-77",
    });
  });

  it("still gives a typed error when the body is not the envelope", async () => {
    const { client } = setup([
      () => new Response("<html>bad gateway</html>", { status: 503 }),
    ]);
    const error = await client
      .call(authRoutes.options)
      .catch((e: unknown) => e);
    expect(error).toMatchObject({
      code: "UPSTREAM_UNAVAILABLE",
      status: 503,
      traceId: "req-1",
    });
  });

  it("throws a NetworkError, with the request id, when nothing answers", async () => {
    const client = new ApiClient({
      fetch: () => Promise.reject(new TypeError("offline")),
      readCookie: () => undefined,
      newRequestId: () => "req-off",
    });
    const error = await client
      .call(authRoutes.options)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NetworkError);
    expect(traceIdOf(error)).toBe("req-off");
  });
});

describe("ApiClient refresh", () => {
  it("refreshes once and retries when a session was started", async () => {
    const { client, fetchMock, onSessionRefreshed } = setup(
      [
        () => reply(401, errorBody("SESSION_EXPIRED")),
        () => reply(200, { data: session }),
        () => reply(200, { data: session }),
      ],
      { op_csrf: "tok" },
    );
    client.markSessionStarted();
    const result = await client.call(authRoutes.me);
    expect(result.data.user.id).toBe(session.user.id);
    const paths = (fetchMock.mock.calls as unknown as [string][]).map(
      ([url]) => url,
    );
    expect(paths).toEqual([
      "/api/v1/auth/me",
      "/api/v1/auth/refresh",
      "/api/v1/auth/me",
    ]);
    expect(onSessionRefreshed).toHaveBeenCalledWith(session);
  });

  it("shares one refresh between calls that fail at the same time", async () => {
    const { client, fetchMock } = setup(
      [
        () => reply(401, errorBody("SESSION_EXPIRED")),
        () => reply(401, errorBody("SESSION_EXPIRED")),
        () => reply(200, { data: session }),
        () => reply(200, { data: session }),
        () => reply(200, { data: session }),
      ],
      { op_csrf: "tok" },
    );
    client.markSessionStarted();
    await Promise.all([client.call(authRoutes.me), client.call(authRoutes.me)]);
    const refreshes = (fetchMock.mock.calls as unknown as [string][]).filter(
      ([url]) => url.endsWith("/auth/refresh"),
    );
    expect(refreshes).toHaveLength(1);
  });

  it("never tries to refresh when no session was ever started", async () => {
    const { client, fetchMock, onSessionEnded } = setup([
      () => reply(401, errorBody("UNAUTHENTICATED")),
    ]);
    await expect(client.call(authRoutes.me)).rejects.toBeInstanceOf(ApiError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(onSessionEnded).not.toHaveBeenCalled();
  });

  it("does not refresh after a failed sign-in", async () => {
    const { client, fetchMock } = setup(
      [() => reply(401, errorBody("INVALID_CREDENTIALS"))],
      { op_csrf: "tok" },
    );
    client.markSessionStarted();
    await expect(
      client.call(authRoutes.login, { email: "a@example.test", password: "x" }),
    ).rejects.toBeInstanceOf(ApiError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("ends the session when the refresh fails, and stops trying", async () => {
    const { client, fetchMock, onSessionEnded } = setup(
      [
        () => reply(401, errorBody("SESSION_EXPIRED")),
        () => reply(401, errorBody("REFRESH_REUSED")),
        () => reply(401, errorBody("UNAUTHENTICATED")),
      ],
      { op_csrf: "tok" },
    );
    client.markSessionStarted();
    const first = await client.call(authRoutes.me).catch((e: unknown) => e);
    expect(first).toMatchObject({ code: "SESSION_EXPIRED" });
    expect(onSessionEnded).toHaveBeenCalledTimes(1);
    // The CSRF cookie may linger, but a ended session is not refreshed again.
    await client.call(authRoutes.me).catch(() => undefined);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("treats the CSRF cookie as proof of an earlier session after a reload", async () => {
    const { client, fetchMock } = setup(
      [
        () => reply(401, errorBody("SESSION_EXPIRED")),
        () => reply(200, { data: session }),
        () => reply(200, { data: session }),
      ],
      { op_csrf: "tok" },
    );
    await client.call(authRoutes.me);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});

describe("ApiClient when a renewal does not work", () => {
  const expired = () => reply(401, errorBody("SESSION_EXPIRED"));
  const page = (status: number) =>
    new Response("<html>not ours</html>", { status });

  it.each([
    [
      "gets no answer",
      () => Promise.reject<Response>(new TypeError("Failed to fetch")),
      NetworkError,
    ],
    [
      "meets a fault of the server",
      () => reply(500, errorBody("INTERNAL_ERROR")),
      ApiError,
    ],
    ["meets the proxy while the server restarts", () => page(502), ApiError],
    ["comes too often", () => reply(429, errorBody("RATE_LIMITED")), ApiError],
    [
      "gets an answer that is no session",
      () => reply(200, { data: { user: 1 } }),
      ContractError,
    ],
    ["is refused by something in between", () => page(403), ApiError],
  ])(
    "keeps the session when the renewal %s, and renews at the next call",
    async (_what, failure, kind) => {
      const { client, fetchMock, onSessionEnded } = setup(
        [
          expired,
          failure,
          expired,
          () => reply(200, { data: session }),
          () => reply(200, { data: session }),
        ],
        { op_csrf: "tok" },
      );
      client.markSessionStarted();

      const error = await client.call(authRoutes.me).catch((e: unknown) => e);
      // What the caller hears is what went wrong, not that the session ended.
      expect(error).toBeInstanceOf(kind);
      expect(error).not.toMatchObject({ code: "SESSION_EXPIRED" });
      expect(onSessionEnded).not.toHaveBeenCalled();
      expect(client.hasSession()).toBe(true);

      const next = await client.call(authRoutes.me);
      expect(next.data.user.role).toBe("SUPPORT");
      expect(asked(fetchMock)).toEqual([
        "/auth/me",
        "/auth/refresh",
        "/auth/me",
        "/auth/refresh",
        "/auth/me",
      ]);
    },
  );

  it.each([
    ["401", "REFRESH_REUSED", () => reply(401, errorBody("REFRESH_REUSED"))],
    ["403", "CSRF_INVALID", () => reply(403, errorBody("CSRF_INVALID"))],
  ])(
    "ends the session when the server itself answers %s, and says what it said",
    async (_status, code, refusal) => {
      const { client, onSessionEnded } = setup([expired, refusal], {
        op_csrf: "tok",
      });
      client.markSessionStarted();
      const error = await client.call(authRoutes.me).catch((e: unknown) => e);
      expect(error).toMatchObject({ code: "SESSION_EXPIRED" });
      expect(onSessionEnded).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ code }),
      );
      expect(client.hasSession()).toBe(false);
    },
  );

  it("tells whoever asked for the renewal how it came out", async () => {
    const { client } = setup(
      [
        () => reply(200, { data: session }),
        () => reply(500, errorBody("INTERNAL_ERROR", "trace-500")),
        () => reply(401, errorBody("SESSION_EXPIRED")),
      ],
      { op_csrf: "tok" },
    );
    client.markSessionStarted();
    expect(await client.refresh()).toEqual({ outcome: "renewed" });
    const failed = await client.refresh();
    expect(failed.outcome).toBe("failed");
    expect(traceIdOf(failed.outcome === "failed" ? failed.error : null)).toBe(
      "trace-500",
    );
    expect(await client.refresh()).toMatchObject({
      outcome: "ended",
      error: { code: "SESSION_EXPIRED" },
    });
  });
});

describe("ApiClient beside another tab of the same browser", () => {
  const expired = () => reply(401, errorBody("SESSION_EXPIRED"));

  /** The other tab has its turn first, and what the server gives it changes the cookie both tabs share. */
  function behindAnotherTab(responses: (() => Response | Promise<Response>)[]) {
    const cookies = { op_csrf: "before" };
    const made = setup(responses, cookies, {
      takeTurns: (work) => {
        cookies.op_csrf = "after";
        return work();
      },
    });
    made.client.markSessionStarted();
    return made;
  }

  it("asks who is signed in, and spends no refresh token, when the other tab renewed while it waited", async () => {
    const { client, fetchMock, onSessionRefreshed } = behindAnotherTab([
      expired,
      () => reply(200, { data: session }),
      () => reply(200, { data: session }),
    ]);
    await client.call(authRoutes.me);
    expect(asked(fetchMock)).toEqual(["/auth/me", "/auth/me", "/auth/me"]);
    // The page learns the new end of the session, as after a renewal of its own.
    expect(onSessionRefreshed).toHaveBeenCalledExactlyOnceWith(session);
  });

  it("renews after all when what the other tab got is over as well", async () => {
    const { client, fetchMock, onSessionEnded } = behindAnotherTab([
      expired,
      expired,
      () => reply(200, { data: session }),
      () => reply(200, { data: session }),
    ]);
    await client.call(authRoutes.me);
    expect(asked(fetchMock)).toEqual([
      "/auth/me",
      "/auth/me",
      "/auth/refresh",
      "/auth/me",
    ]);
    expect(onSessionEnded).not.toHaveBeenCalled();
  });

  it("keeps the session, and spends no refresh token, when it cannot learn who is signed in", async () => {
    const { client, fetchMock, onSessionEnded } = behindAnotherTab([
      expired,
      () => Promise.reject<Response>(new TypeError("Failed to fetch")),
    ]);
    await expect(client.call(authRoutes.me)).rejects.toBeInstanceOf(
      NetworkError,
    );
    expect(asked(fetchMock)).toEqual(["/auth/me", "/auth/me"]);
    expect(onSessionEnded).not.toHaveBeenCalled();
  });

  it("spends one refresh token on two calls, also when the second is refused only after the renewal", async () => {
    const cookies = { op_csrf: "before" };
    let refuseTheSecond: () => void = () => undefined;
    const { client, fetchMock } = setup(
      [
        expired,
        () =>
          new Promise<Response>((resolve) => {
            refuseTheSecond = () => {
              resolve(expired());
            };
          }),
        () => {
          cookies.op_csrf = "after";
          return reply(200, { data: session });
        },
        () => reply(200, { data: session }),
        () => reply(200, { data: session }),
        () => reply(200, { data: session }),
      ],
      cookies,
    );
    client.markSessionStarted();
    const first = client.call(authRoutes.me);
    const second = client.call(authRoutes.me);
    await first;
    refuseTheSecond();
    await second;
    expect(
      asked(fetchMock).filter((path) => path === "/auth/refresh"),
    ).toHaveLength(1);
  });
});

describe("ApiClient.catchUp, for what asks by itself", () => {
  const other = sessionFor("FINANCE");

  /** A tab that knows one session, and the cookies every tab of the browser shares. */
  function signedIn(responses: (() => Response | Promise<Response>)[]) {
    const cookies: Record<string, string> = { op_csrf: "first" };
    const made = setup(responses, cookies);
    made.client.markSessionStarted();
    return { ...made, cookies };
  }

  it("asks nothing while the session is the one this tab knows", async () => {
    const { client, fetchMock } = signedIn([]);
    expect(await client.catchUp()).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("asks once who is signed in after another tab renewed the session, and spends no refresh token", async () => {
    const { client, fetchMock, cookies, onSessionRefreshed } = signedIn([
      () => reply(200, { data: session }),
    ]);
    cookies.op_csrf = "second";
    expect(await client.catchUp()).toBe(true);
    expect(await client.catchUp()).toBe(true);
    expect(asked(fetchMock)).toEqual(["/auth/me"]);
    expect(onSessionRefreshed).toHaveBeenCalledExactlyOnceWith(session);
  });

  it("tells the app of somebody else who signed in at another tab, before it answers", async () => {
    const { client, cookies, onSessionRefreshed } = signedIn([
      () => reply(200, { data: other }),
    ]);
    cookies.op_csrf = "theirs";
    expect(await client.catchUp()).toBe(true);
    expect(onSessionRefreshed).toHaveBeenCalledExactlyOnceWith(other);
  });

  it("does not know when nobody answers, and finds out the next time", async () => {
    const { client, cookies, onSessionEnded, onSessionRefreshed } = signedIn([
      () => Promise.reject<Response>(new TypeError("Failed to fetch")),
      () => reply(200, { data: other }),
    ]);
    cookies.op_csrf = "theirs";
    expect(await client.catchUp()).toBe(false);
    expect(onSessionEnded).not.toHaveBeenCalled();
    expect(await client.catchUp()).toBe(true);
    expect(onSessionRefreshed).toHaveBeenCalledExactlyOnceWith(other);
  });

  it("ends the session when another tab signed out, and asks no more until somebody signs in", async () => {
    const { client, fetchMock, cookies, onSessionEnded, onSessionRefreshed } =
      signedIn([
        () => reply(401, errorBody("SESSION_EXPIRED")),
        () => reply(200, { data: other }),
      ]);
    delete cookies.op_csrf;
    expect(await client.catchUp()).toBe(false);
    expect(await client.catchUp()).toBe(false);
    expect(asked(fetchMock)).toEqual(["/auth/refresh"]);
    expect(onSessionEnded).toHaveBeenCalledOnce();

    cookies.op_csrf = "theirs";
    expect(await client.catchUp()).toBe(true);
    expect(asked(fetchMock)).toEqual(["/auth/refresh", "/auth/me"]);
    expect(onSessionRefreshed).toHaveBeenCalledExactlyOnceWith(other);
  });

  it("has nothing to catch up with once this tab has signed out", async () => {
    const { client, fetchMock, cookies } = signedIn([]);
    client.markSessionEnded();
    cookies.op_csrf = "theirs";
    expect(await client.catchUp()).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("ApiClient, for a page that may be somebody else's by now", () => {
  const other = sessionFor("FINANCE");
  const ok = () => reply(200, { data: { ok: true } });
  const me = (who: typeof session) => () => reply(200, { data: who });
  const over = () => reply(401, errorBody("SESSION_EXPIRED"));
  const lost = () => Promise.reject<Response>(new TypeError("Failed to fetch"));

  /** Support's tab, and the cookies every tab of the browser shares. */
  function supportsTab(responses: (() => Response | Promise<Response>)[]) {
    const cookies: Record<string, string> = { op_csrf: "supports" };
    const made = setup(responses, cookies);
    made.client.markSessionStarted(session.user.id);
    return { ...made, cookies };
  }

  const press = (client: ApiClient) =>
    client.request({
      method: "POST",
      url: "/api/v1/orders/SO-0006/cancel",
      body: { reason: "Synthetic" },
    });

  it("asks nothing extra while the session is the one this tab knows", async () => {
    const { client, fetchMock } = supportsTab([ok]);
    await press(client);
    expect(asked(fetchMock)).toEqual(["/orders/SO-0006/cancel"]);
  });

  it("goes on for the same person, and spends no refresh token on asking", async () => {
    const { client, fetchMock, cookies, onSessionRefreshed } = supportsTab([
      me(session),
      ok,
      ok,
    ]);
    cookies.op_csrf = "renewed";
    await press(client);
    expect(asked(fetchMock)).toEqual(["/auth/me", "/orders/SO-0006/cancel"]);
    expect(sentHeaders(fetchMock, 1)[HEADERS.csrf]).toBe("renewed");
    expect(onSessionRefreshed).toHaveBeenCalledExactlyOnceWith(session);
    // Known from now on.
    await press(client);
    expect(asked(fetchMock)).toHaveLength(3);
  });

  it("sends nothing for another person, and tells the app who is signed in now", async () => {
    const { client, fetchMock, cookies, onSessionRefreshed } = supportsTab([
      me(other),
      ok,
    ]);
    cookies.op_csrf = "theirs";
    await expect(press(client)).rejects.toBeInstanceOf(AnotherPersonError);
    expect(asked(fetchMock)).toEqual(["/auth/me"]);
    expect(onSessionRefreshed).toHaveBeenCalledExactlyOnceWith(other);
    // The page is theirs now, and so is what is pressed in it.
    await press(client);
    expect(asked(fetchMock)).toEqual(["/auth/me", "/orders/SO-0006/cancel"]);
  });

  it.each([
    ["an answer", (client: ApiClient) => client.call(authRoutes.me)],
    [
      "a file",
      (client: ApiClient) =>
        client.download("/api/v1/documents/1/file", {
          mediaType: DOCUMENT_FILE_MEDIA_TYPE,
          maxBytes: 10,
        }),
    ],
    [
      "live news",
      (client: ApiClient) =>
        client.stream("/api/v1/live", {
          mediaType: "text/event-stream",
          signal: new AbortController().signal,
        }),
    ],
    [
      "a file it sends",
      (client: ApiClient) =>
        client.upload(pictureRoutes.upload, new Blob(["x"])),
    ],
  ])("does not ask as another person either: %s", async (_what, ask) => {
    const { client, fetchMock, cookies } = supportsTab([me(other)]);
    cookies.op_csrf = "theirs";
    await expect(ask(client)).rejects.toBeInstanceOf(AnotherPersonError);
    expect(asked(fetchMock)).toEqual(["/auth/me"]);
  });

  it("asks once for all that is pressed or asked at the same time", async () => {
    const { client, fetchMock, cookies } = supportsTab([me(other)]);
    cookies.op_csrf = "theirs";
    const outcomes = await Promise.allSettled([
      press(client),
      client.call(authRoutes.me),
      press(client),
    ]);
    expect(outcomes.map(({ status }) => status)).toEqual([
      "rejected",
      "rejected",
      "rejected",
    ]);
    expect(asked(fetchMock)).toEqual(["/auth/me"]);
  });

  it("sends nothing while nobody says who is signed in, and finds out at the next press", async () => {
    const { client, fetchMock, cookies, onSessionEnded } = supportsTab([
      lost,
      me(session),
      ok,
    ]);
    cookies.op_csrf = "renewed";
    await expect(press(client)).rejects.toBeInstanceOf(NetworkError);
    expect(asked(fetchMock)).toEqual(["/auth/me"]);
    expect(onSessionEnded).not.toHaveBeenCalled();
    await press(client);
    expect(asked(fetchMock)).toEqual([
      "/auth/me",
      "/auth/me",
      "/orders/SO-0006/cancel",
    ]);
  });

  it("sends nothing when the other session is over as well, and says so", async () => {
    const { client, fetchMock, cookies, onSessionEnded } = supportsTab([
      over,
      over,
    ]);
    cookies.op_csrf = "theirs";
    await expect(press(client)).rejects.toMatchObject({
      code: "SESSION_EXPIRED",
    });
    expect(asked(fetchMock)).toEqual(["/auth/me", "/auth/refresh"]);
    expect(onSessionEnded).toHaveBeenCalledOnce();
  });

  it("leaves it to the server to refuse when another tab signed out", async () => {
    const { client, fetchMock, cookies, onSessionEnded } = supportsTab([
      () => reply(401, errorBody("UNAUTHENTICATED", "trace-first")),
      () => reply(403, errorBody("CSRF_INVALID")),
    ]);
    delete cookies.op_csrf;
    // The words are those of the first refusal: they fit what has happened.
    await expect(press(client)).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
      traceId: "trace-first",
    });
    expect(asked(fetchMock)).toEqual([
      "/orders/SO-0006/cancel",
      "/auth/refresh",
    ]);
    expect(onSessionEnded).toHaveBeenCalledOnce();
  });

  describe("whose own session is over", () => {
    /** The server says no, and takes the cookies back, as it does. */
    async function endedTab(next: (() => Response | Promise<Response>)[]) {
      const tab = supportsTab([over, over, ...next]);
      await expect(press(tab.client)).rejects.toMatchObject({
        code: "SESSION_EXPIRED",
      });
      delete tab.cookies.op_csrf;
      expect(tab.onSessionEnded).toHaveBeenCalledOnce();
      tab.fetchMock.mockClear();
      return tab;
    }

    it("sends nothing as somebody who has signed in at another tab since", async () => {
      const { client, fetchMock, cookies, onSessionRefreshed } = await endedTab(
        [me(other)],
      );
      cookies.op_csrf = "theirs";
      await expect(press(client)).rejects.toBeInstanceOf(AnotherPersonError);
      expect(asked(fetchMock)).toEqual(["/auth/me"]);
      expect(onSessionRefreshed).toHaveBeenCalledExactlyOnceWith(other);
    });

    it("goes on when it is the same person who has", async () => {
      const { client, fetchMock, cookies, onSessionRefreshed } = await endedTab(
        [me(session), ok],
      );
      cookies.op_csrf = "supports again";
      await press(client);
      expect(asked(fetchMock)).toEqual(["/auth/me", "/orders/SO-0006/cancel"]);
      expect(onSessionRefreshed).toHaveBeenCalledExactlyOnceWith(session);
      expect(client.hasSession()).toBe(true);
    });

    it("leaves it to the server to refuse while nobody has", async () => {
      const { client, fetchMock, onSessionEnded } = await endedTab([over]);
      await expect(press(client)).rejects.toMatchObject({
        code: "SESSION_EXPIRED",
      });
      // No second try to renew what is over.
      expect(asked(fetchMock)).toEqual(["/orders/SO-0006/cancel"]);
      expect(onSessionEnded).toHaveBeenCalledOnce();
    });
  });

  it("asks again when somebody signs in while it learns who is there", async () => {
    const { client, fetchMock, cookies } = supportsTab([
      () => {
        cookies.op_csrf = "theirs";
        return reply(200, { data: session });
      },
      me(other),
    ]);
    cookies.op_csrf = "renewed";
    await expect(press(client)).rejects.toBeInstanceOf(AnotherPersonError);
    expect(asked(fetchMock)).toEqual(["/auth/me", "/auth/me"]);
  });

  it("does not take their cookies for its own when they sign in as the page opens", async () => {
    const cookies = { op_csrf: "supports" };
    const { client, fetchMock } = setup(
      [
        () => {
          cookies.op_csrf = "theirs";
          return reply(200, { data: session });
        },
        me(other),
      ],
      cookies,
    );
    expect(await client.me()).toEqual(session);
    await expect(press(client)).rejects.toBeInstanceOf(AnotherPersonError);
    expect(asked(fetchMock)).toEqual(["/auth/me", "/auth/me"]);
  });

  it("names the session it was checked for, should the cookies change as it goes out", async () => {
    const { client, fetchMock, cookies } = supportsTab([ok]);
    await client.request({
      method: "POST",
      url: "/api/v1/orders/SO-0006/cancel",
      body: {
        // Written out after the check, and before the request leaves.
        get reason() {
          cookies.op_csrf = "theirs";
          return "Synthetic";
        },
      },
    });
    expect(sentHeaders(fetchMock, 0)[HEADERS.csrf]).toBe("supports");
  });

  it("does not send a refused request again when somebody else signed in while it was away", async () => {
    const { client, fetchMock, cookies, onSessionRefreshed } = supportsTab([
      () => {
        cookies.op_csrf = "theirs";
        return over();
      },
      me(other),
    ]);
    await expect(press(client)).rejects.toBeInstanceOf(AnotherPersonError);
    expect(asked(fetchMock)).toEqual(["/orders/SO-0006/cancel", "/auth/me"]);
    expect(onSessionRefreshed).toHaveBeenCalledExactlyOnceWith(other);
  });

  it.each([
    ["while this session was open", () => undefined],
    [
      "after this session had ended",
      (client: ApiClient) => {
        client.markSessionEnded();
      },
    ],
  ])(
    "does not send it again either when they signed in at this very tab, %s",
    async (_when, before) => {
      const { client, fetchMock, cookies } = supportsTab([
        () => {
          // The answer of their sign-in was here before the refusal.
          cookies.op_csrf = "theirs";
          client.markSessionStarted(other.user.id);
          return over();
        },
        me(other),
      ]);
      before(client);
      await expect(press(client)).rejects.toBeInstanceOf(AnotherPersonError);
      expect(asked(fetchMock)).toEqual(["/orders/SO-0006/cancel", "/auth/me"]);
    },
  );

  describe("with a file that took a while", () => {
    /** Support's tab, once all of the file is here and before it is handed over. */
    async function fileIsHere(
      then: (cookies: Record<string, string>) => void,
      ...next: (() => Response | Promise<Response>)[]
    ) {
      const file = fileInPieces();
      const tab = supportsTab([() => file.answer(), ...next]);
      const taken = tab.client
        .take(
          { path: AUDIT_PACKS_PATH, request: auditPackScopeSchema },
          { kind: "order", value: "SO-0006" },
          { mediaType: "application/zip", maxBytes: 10 },
        )
        .catch((error: unknown) => error);
      file.send(new Uint8Array([1, 2, 3]));
      await vi.waitFor(() => {
        expect(file.taken()).toBe(true);
      });
      then(tab.cookies);
      file.end();
      return { ...tab, outcome: await taken };
    }

    it("asks nothing more while nobody else has signed in", async () => {
      const { outcome, fetchMock } = await fileIsHere(() => undefined);
      expect(outcome).toBeInstanceOf(Blob);
      expect(asked(fetchMock)).toEqual(["/audit-packs"]);
    });

    it("hands it over when another tab has only renewed the session", async () => {
      const { outcome, fetchMock } = await fileIsHere((cookies) => {
        cookies.op_csrf = "renewed";
      }, me(session));
      expect(outcome).toBeInstanceOf(Blob);
      expect(asked(fetchMock)).toEqual(["/audit-packs", "/auth/me"]);
    });

    it("gives it to nobody when somebody else has signed in at another tab", async () => {
      const { outcome, onSessionRefreshed } = await fileIsHere((cookies) => {
        cookies.op_csrf = "theirs";
      }, me(other));
      expect(outcome).toBeInstanceOf(AnotherPersonError);
      expect(onSessionRefreshed).toHaveBeenCalledExactlyOnceWith(other);
    });

    it("gives it to nobody when the person has signed out at another tab, and says that the session is over", async () => {
      const { outcome, fetchMock, onSessionEnded } = await fileIsHere(
        (cookies) => {
          delete cookies.op_csrf;
        },
        over,
      );
      expect(outcome).toMatchObject({ code: "SESSION_EXPIRED" });
      expect(asked(fetchMock)).toEqual(["/audit-packs", "/auth/refresh"]);
      expect(onSessionEnded).toHaveBeenCalledOnce();
    });
  });

  it.each([
    [
      "a sign-in",
      "/auth/demo-login",
      me(session),
      (client: ApiClient) =>
        client.call(authRoutes.demoLogin, { role: "SUPPORT" }),
    ],
    [
      "a sign-out",
      "/auth/logout",
      ok,
      (client: ApiClient) => client.call(authRoutes.logout),
    ],
  ])(
    "never holds back %s, whoever is signed in",
    async (_what, path, answer, send) => {
      const { client, fetchMock, cookies } = supportsTab([answer]);
      cookies.op_csrf = "theirs";
      await send(client);
      expect(asked(fetchMock)).toEqual([path]);
      // The server lets it pass: it names the session that is open now.
      expect(sentHeaders(fetchMock, 0)[HEADERS.csrf]).toBe("theirs");
    },
  );
});

describe("ApiClient raw bodies", () => {
  const mine = {
    approved: null,
    pending: null,
    notice: null,
    uploads: { used: 1, limit: 10 },
  };
  const bytes = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], {
    type: "image/jpeg",
  });

  function sentBody(fetchMock: ReturnType<typeof vi.fn>, call = 0) {
    const calls = fetchMock.mock.calls as unknown as [string, RequestInit][];
    return calls[call]?.[1].body;
  }

  it("sends the blob as it is, with its own content type and the CSRF header", async () => {
    const { client, fetchMock } = setup([() => reply(200, { data: mine })], {
      op_csrf: "tok-raw",
    });
    const result = await client.upload(pictureRoutes.upload, bytes);
    expect(result.data.uploads.used).toBe(1);
    expect(sentBody(fetchMock)).toBe(bytes);
    const headers = sentHeaders(fetchMock);
    expect(headers["Content-Type"]).toBe("image/jpeg");
    expect(headers[HEADERS.csrf]).toBe("tok-raw");
  });

  it("sends the same blob again after a refresh", async () => {
    const { client, fetchMock } = setup(
      [
        () => reply(401, errorBody("SESSION_EXPIRED")),
        () => reply(200, { data: session }),
        () => reply(200, { data: mine }),
      ],
      { op_csrf: "tok" },
    );
    client.markSessionStarted();
    await client.upload(pictureRoutes.upload, bytes);
    const paths = (fetchMock.mock.calls as unknown as [string][]).map(
      ([url]) => url,
    );
    expect(paths).toEqual([
      "/api/v1/profile-pictures/mine",
      "/api/v1/auth/refresh",
      "/api/v1/profile-pictures/mine",
    ]);
    expect(sentBody(fetchMock, 0)).toBe(bytes);
    expect(sentBody(fetchMock, 2)).toBe(bytes);
  });

  it("still throws a typed error that carries the picture's refusal code and the trace id", async () => {
    const body = {
      error: {
        code: "VALIDATION_FAILED",
        message: "The picture must be square.",
        details: [{ path: "picture", message: "not_square" }],
        traceId: "trace-picture-1",
      },
    };
    const { client } = setup([() => reply(400, body)], { op_csrf: "tok" });
    const error = await client
      .upload(pictureRoutes.upload, bytes)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 400,
      traceId: "trace-picture-1",
      details: [{ path: "picture", message: "not_square" }],
    });
  });

  it("sends the headers a call names, and never lets them replace the content type, the CSRF header or the request id", async () => {
    const { client, fetchMock } = setup([() => reply(200, { data: mine })], {
      op_csrf: "tok-real",
    });
    await client.upload(pictureRoutes.upload, bytes, {
      headers: {
        "X-File-Name": "PO%204501%20%E2%80%93%20Acme.pdf",
        "Content-Type": "text/html",
        [HEADERS.csrf]: "forged",
        [HEADERS.requestId]: "forged",
      },
    });
    const headers = sentHeaders(fetchMock);
    expect(headers["X-File-Name"]).toBe("PO%204501%20%E2%80%93%20Acme.pdf");
    expect(headers["Content-Type"]).toBe("image/jpeg");
    expect(headers[HEADERS.csrf]).toBe("tok-real");
    expect(headers[HEADERS.requestId]).toBe("req-1");
  });

  it("drops a caller's copy of a fixed header whatever its case, so fetch has nothing to join", async () => {
    const { client, fetchMock } = setup([() => reply(200, { data: mine })], {
      op_csrf: "tok-real",
    });
    await client.upload(pictureRoutes.upload, bytes, {
      headers: {
        "x-file-name": "po.pdf",
        "content-type": "text/html",
        accept: "text/html",
        [HEADERS.csrf.toLowerCase()]: "forged",
        [HEADERS.requestId.toLowerCase()]: "forged",
      },
    });
    const sent = sentHeaders(fetchMock);
    expect(sent["x-file-name"]).toBe("po.pdf");
    expect(sent["Content-Type"]).toBe("image/jpeg");
    expect(sent.Accept).toBe("application/json");
    expect(sent[HEADERS.csrf]).toBe("tok-real");
    expect(sent[HEADERS.requestId]).toBe("req-1");
    const lower = Object.keys(sent).map((name) => name.toLowerCase());
    expect(new Set(lower).size).toBe(lower.length);
  });

  it("sends the same headers again after a refresh", async () => {
    const { client, fetchMock } = setup(
      [
        () => reply(401, errorBody("SESSION_EXPIRED")),
        () => reply(200, { data: session }),
        () => reply(200, { data: mine }),
      ],
      { op_csrf: "tok" },
    );
    client.markSessionStarted();
    await client.upload(pictureRoutes.upload, bytes, {
      headers: { "X-File-Name": "a.pdf" },
    });
    expect(sentHeaders(fetchMock, 0)["X-File-Name"]).toBe("a.pdf");
    expect(sentHeaders(fetchMock, 2)["X-File-Name"]).toBe("a.pdf");
    expect(sentHeaders(fetchMock, 1)["X-File-Name"]).toBeUndefined();
  });

  it("waits as long as the call says, and 15 seconds when it says nothing", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    try {
      const { client } = setup([
        () => reply(200, { data: mine }),
        () => reply(200, { data: mine }),
      ]);
      await client.upload(pictureRoutes.upload, bytes);
      await client.upload(pictureRoutes.upload, bytes, { timeoutMs: 60_000 });
      expect(timeout.mock.calls.map(([ms]) => ms)).toEqual([15_000, 60_000]);
    } finally {
      timeout.mockRestore();
    }
  });

  it("sends no body at all when a route that takes raw bytes is called without any", async () => {
    const { client, fetchMock } = setup([() => reply(200, { data: mine })]);
    await client.call(pictureRoutes.mine);
    expect(sentBody(fetchMock)).toBeUndefined();
  });
});

describe("ApiClient streams", () => {
  const eventStream = { "Content-Type": "text/event-stream; charset=utf-8" };
  const options = () => ({
    mediaType: "text/event-stream",
    signal: new AbortController().signal,
  });
  const words = (body: ReadableStream<Uint8Array>) => new Response(body).text();

  it("hands over the open body, asking for its media type, with the request id and no CSRF header", async () => {
    const { client, fetchMock } = setup(
      [() => new Response("data: a\n\n", { headers: eventStream })],
      { op_csrf: "tok" },
    );
    const body = await client.stream("/live", options());
    expect(await words(body)).toBe("data: a\n\n");
    const calls = fetchMock.mock.calls as unknown as [string, RequestInit][];
    expect(calls[0]?.[0]).toBe("/api/v1/live");
    const headers = sentHeaders(fetchMock);
    expect(headers.Accept).toBe("text/event-stream");
    expect(headers[HEADERS.requestId]).toBe("req-1");
    expect(headers[HEADERS.csrf]).toBeUndefined();
  });

  it("refreshes once after a 401 and opens it then", async () => {
    const { client, fetchMock } = setup([
      () => reply(401, errorBody("SESSION_EXPIRED")),
      () => reply(200, { data: session }),
      () => new Response("data: b\n\n", { headers: eventStream }),
    ]);
    client.markSessionStarted();
    const body = await client.stream("/live", options());
    expect(await words(body)).toBe("data: b\n\n");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("says how long a busy server wants it to wait", async () => {
    const { client } = setup([
      () =>
        reply(429, errorBody("RATE_LIMITED", "t-429"), { "Retry-After": "30" }),
    ]);
    const error = await client
      .stream("/live", options())
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 429, retryAfterSeconds: 30 });
  });

  it("refuses a 200 that is no stream, such as a proxy's page, and does not keep it open", async () => {
    const cancelled = vi.fn();
    const { client } = setup([
      () =>
        new Response(new ReadableStream({ cancel: cancelled }), {
          headers: { "Content-Type": "text/html" },
        }),
    ]);
    const error = await client
      .stream("/live", options())
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ContractError);
    expect(traceIdOf(error)).toBe("req-1");
    expect(cancelled).toHaveBeenCalledOnce();
  });

  it("waits 15 seconds for the headers, and for as long as it takes after them", async () => {
    vi.useFakeTimers();
    // The limit of every other call. It would cut the stream itself, and it runs on a clock of its own.
    const limit = vi.spyOn(AbortSignal, "timeout");
    try {
      const signals: AbortSignal[] = [];
      let answer: (response: Response) => void = () => undefined;
      const client = new ApiClient({
        fetch: ((_url: string, init: RequestInit) => {
          const signal = must(init.signal);
          signals.push(signal);
          return new Promise<Response>((resolve, reject) => {
            answer = resolve;
            signal.addEventListener("abort", () => {
              reject(signal.reason as Error);
            });
          });
        }) as typeof fetch,
        readCookie: () => undefined,
        newRequestId: () => "req-late",
      });

      const late = client.stream("/live", options()).catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(14_999);
      expect(signals[0]?.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(await late).toBeInstanceOf(NetworkError);

      const opening = client.stream("/live", options());
      await vi.advanceTimersByTimeAsync(10_000);
      answer(new Response(new ReadableStream(), { headers: eventStream }));
      await opening;
      await vi.advanceTimersByTimeAsync(3_600_000);
      expect(signals[1]?.aborted).toBe(false);
      expect(limit).not.toHaveBeenCalled();
    } finally {
      limit.mockRestore();
      vi.useRealTimers();
    }
  });

  it("ends with the caller's signal", async () => {
    const { client, fetchMock } = setup([
      () => new Response(new ReadableStream(), { headers: eventStream }),
    ]);
    const mine = new AbortController();
    await client.stream("/live", { ...options(), signal: mine.signal });
    const calls = fetchMock.mock.calls as unknown as [string, RequestInit][];
    const sent = calls[0]?.[1].signal;
    expect(sent?.aborted).toBe(false);
    mine.abort();
    expect(sent?.aborted).toBe(true);
  });
});

describe("ApiClient downloads", () => {
  const path = documentFilePath("0192b2b0-0000-7000-8000-000000000001");
  const options = {
    mediaType: DOCUMENT_FILE_MEDIA_TYPE,
    maxBytes: DOCUMENT_LIMITS.maxBytes,
  };
  const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]);

  function file(headers: Record<string, string> = {}, body: BodyInit = pdf) {
    return new Response(body, {
      status: 200,
      headers: { "Content-Type": "application/pdf", ...headers },
    });
  }

  it("brings the bytes back, asking for a PDF, with the request id and no CSRF header", async () => {
    const { client, fetchMock } = setup([() => file()], { op_csrf: "tok" });
    const bytes = await client.download(path, options);
    expect(new Uint8Array(bytes)).toEqual(pdf);
    const calls = fetchMock.mock.calls as unknown as [string, RequestInit][];
    expect(calls[0]?.[0]).toBe(path);
    expect(calls[0]?.[1].method).toBe("GET");
    const headers = sentHeaders(fetchMock);
    expect(headers.Accept).toBe("application/pdf");
    expect(headers[HEADERS.requestId]).toBe("req-1");
    expect(headers[HEADERS.csrf]).toBeUndefined();
  });

  it("refreshes once after a 401 and asks again", async () => {
    const { client, fetchMock } = setup(
      [
        () => reply(401, errorBody("SESSION_EXPIRED")),
        () => reply(200, { data: session }),
        () => file(),
      ],
      { op_csrf: "tok" },
    );
    client.markSessionStarted();
    const bytes = await client.download(path, options);
    expect(bytes.byteLength).toBe(pdf.length);
    const urls = (fetchMock.mock.calls as unknown as [string][]).map(
      ([url]) => url,
    );
    expect(urls).toEqual([path, "/api/v1/auth/refresh", path]);
    expect(sentHeaders(fetchMock, 2).Accept).toBe("application/pdf");
  });

  it("does not ask a third time when the retry is a 401 too", async () => {
    const { client, fetchMock } = setup(
      [
        () => reply(401, errorBody("SESSION_EXPIRED")),
        () => reply(200, { data: session }),
        () => reply(401, errorBody("SESSION_EXPIRED")),
      ],
      { op_csrf: "tok" },
    );
    client.markSessionStarted();
    await expect(client.download(path, options)).rejects.toBeInstanceOf(
      ApiError,
    );
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("turns an error envelope into an ApiError with its trace id", async () => {
    const body = {
      error: {
        code: "NOT_FOUND",
        message: "Document was not found.",
        details: null,
        traceId: "trace-file-404",
      },
    };
    const { client } = setup([() => reply(404, body)]);
    const error = await client.download(path, options).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      code: "NOT_FOUND",
      status: 404,
      traceId: "trace-file-404",
    });
  });

  it("refuses a 200 that is not a PDF, such as a proxy's page, as a ContractError with the trace id", async () => {
    const { client } = setup([
      () =>
        new Response("<html>login</html>", {
          status: 200,
          headers: {
            "Content-Type": "text/html",
            [HEADERS.requestId]: "trace-proxy",
          },
        }),
    ]);
    const error = await client.download(path, options).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ContractError);
    expect(traceIdOf(error)).toBe("trace-proxy");
  });

  it("refuses a Content-Length over 10 MiB before the body is read", async () => {
    const { client } = setup([
      () =>
        file({
          "Content-Length": String(DOCUMENT_LIMITS.maxBytes + 1),
        }),
    ]);
    const arrayBuffer = vi.spyOn(Response.prototype, "arrayBuffer");
    try {
      const error = await client
        .download(path, options)
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ContractError);
      expect(arrayBuffer).not.toHaveBeenCalled();
    } finally {
      arrayBuffer.mockRestore();
    }
  });

  it("refuses a body over 10 MiB that declared no length, and takes one of exactly 10 MiB", async () => {
    const big = new Uint8Array(DOCUMENT_LIMITS.maxBytes + 1);
    const exact = new Uint8Array(DOCUMENT_LIMITS.maxBytes);
    const { client } = setup([() => file({}, big), () => file({}, exact)]);
    await expect(client.download(path, options)).rejects.toBeInstanceOf(
      ContractError,
    );
    const bytes = await client.download(path, options);
    expect(bytes.byteLength).toBe(DOCUMENT_LIMITS.maxBytes);
  });

  it("waits a minute for the call, and lets the caller's signal cancel it", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    try {
      const { client, fetchMock } = setup([() => file()]);
      const controller = new AbortController();
      await client.download(path, { ...options, signal: controller.signal });
      expect(timeout.mock.calls.map(([ms]) => ms)).toEqual([60_000]);
      const calls = fetchMock.mock.calls as unknown as [string, RequestInit][];
      const sent = calls[0]?.[1].signal;
      expect(sent?.aborted).toBe(false);
      controller.abort();
      expect(sent?.aborted).toBe(true);
    } finally {
      timeout.mockRestore();
    }
  });

  it("reports a network failure as a NetworkError", async () => {
    const client = new ApiClient({
      fetch: () => Promise.reject(new TypeError("offline")),
      readCookie: () => undefined,
      newRequestId: () => "req-9",
    });
    const error = await client.download(path, options).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NetworkError);
    expect(traceIdOf(error)).toBe("req-9");
  });
});

describe("ApiClient.take, for a file that is made while it is sent", () => {
  const route = { path: AUDIT_PACKS_PATH, request: auditPackScopeSchema };
  const scope = { kind: "order", value: "SO-0006" } as const;
  const options = { mediaType: "application/zip", maxBytes: 8 };
  const bytes = (...values: number[]) => new Uint8Array(values);
  /** A client whose request gets this answer, which its signal can break off. */
  const taking = (
    answer: (init: RequestInit) => Response | Promise<Response>,
  ) =>
    new ApiClient({
      fetch: ((_url: string, init: RequestInit) =>
        Promise.resolve(answer(init))) as typeof fetch,
      readCookie: () => undefined,
      newRequestId: () => "req-take",
    });
  const contentOf = async (file: Blob) =>
    new Uint8Array(await file.arrayBuffer());

  it("sends what it is about with the CSRF token, and hands over each piece and then the whole", async () => {
    const file = fileInPieces();
    const { client, fetchMock } = setup([() => file.answer()], {
      op_csrf: "tok-1",
    });
    const pieces: number[] = [];
    const whole = client.take(route, scope, {
      ...options,
      onPiece: (piece) => pieces.push(piece.byteLength),
    });
    file.send(bytes(1, 2, 3));
    file.send(bytes(4, 5));
    file.end();
    const taken = await whole;
    expect(taken.type).toBe("application/zip");
    expect(await contentOf(taken)).toEqual(bytes(1, 2, 3, 4, 5));
    expect(pieces).toEqual([3, 2]);
    const calls = fetchMock.mock.calls as unknown as [string, RequestInit][];
    expect(calls[0]?.[0]).toBe("/api/v1/audit-packs");
    expect(calls[0]?.[1].method).toBe("POST");
    expect(calls[0]?.[1].body).toBe(JSON.stringify(scope));
    expect(sentHeaders(fetchMock)).toMatchObject({
      Accept: "application/zip",
      "Content-Type": "application/json",
      [HEADERS.csrf]: "tok-1",
      [HEADERS.requestId]: "req-1",
    });
  });

  it("sends nothing that the shared schema refuses", async () => {
    const { client, fetchMock } = setup([]);
    await expect(
      client.take(route, { kind: "order", value: "SO 6" }, options),
    ).rejects.toBeInstanceOf(ContractError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refreshes once after a 401 and asks again with the new token", async () => {
    const cookies: Record<string, string> = { op_csrf: "tok-1" };
    const file = fileInPieces();
    const { client, fetchMock } = setup(
      [
        () => reply(401, errorBody("SESSION_EXPIRED")),
        () => {
          cookies.op_csrf = "tok-2";
          return reply(200, { data: session });
        },
        () => file.answer(),
      ],
      cookies,
    );
    client.markSessionStarted(session.user.id);
    const whole = client.take(route, scope, options);
    file.send(bytes(7));
    file.end();
    expect(await contentOf(await whole)).toEqual(bytes(7));
    expect(asked(fetchMock)).toEqual([
      "/audit-packs",
      "/auth/refresh",
      "/audit-packs",
    ]);
    expect(sentHeaders(fetchMock, 2)[HEADERS.csrf]).toBe("tok-2");
  });

  it("turns a refusal into an ApiError with its trace id", async () => {
    const { client } = setup([
      () => reply(429, errorBody("RATE_LIMITED", "trace-busy")),
    ]);
    await expect(client.take(route, scope, options)).rejects.toMatchObject({
      code: "RATE_LIMITED",
      status: 429,
      traceId: "trace-busy",
    });
  });

  it("refuses a 200 that is another kind of file, and does not keep it open", async () => {
    const page = fileInPieces("text/html");
    const { client } = setup([() => page.answer()]);
    const error = await client
      .take(route, scope, options)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ContractError);
    expect(traceIdOf(error)).toBe("req-1");
    expect(page.cancelled).toHaveBeenCalledOnce();
  });

  it("takes as much as is allowed and not a byte more", async () => {
    const exact = fileInPieces();
    const more = fileInPieces();
    const { client } = setup([() => exact.answer(), () => more.answer()]);
    const whole = client.take(route, scope, options);
    exact.send(new Uint8Array(8));
    exact.end();
    expect((await whole).size).toBe(8);

    const told = vi.fn();
    const refused = client.take(route, scope, { ...options, onPiece: told });
    more.send(new Uint8Array(8));
    more.send(new Uint8Array(1));
    await expect(refused).rejects.toBeInstanceOf(ContractError);
    expect(told).toHaveBeenCalledTimes(1);
    expect(more.cancelled).toHaveBeenCalledOnce();
  });

  it("ends when the caller cannot use a piece, and gives back what the caller threw", async () => {
    const file = fileInPieces();
    const { client } = setup([() => file.answer()]);
    const wrong = new Error("not what I asked for");
    const whole = client.take(route, scope, {
      ...options,
      onPiece: () => {
        throw wrong;
      },
    });
    file.send(bytes(1));
    await expect(whole).rejects.toBe(wrong);
    expect(file.cancelled).toHaveBeenCalledOnce();
  });

  it("is a NetworkError when it breaks off half way", async () => {
    const file = fileInPieces();
    const { client } = setup([() => file.answer()]);
    const whole = client
      .take(route, scope, options)
      .catch((error: unknown) => error);
    file.send(bytes(1, 2));
    // Broken once the first piece is taken: an error throws away what waits.
    await vi.waitFor(() => {
      expect(file.taken()).toBe(true);
    });
    file.snap();
    const error = await whole;
    expect(error).toBeInstanceOf(NetworkError);
    expect(traceIdOf(error)).toBe("req-1");
  });

  it("is a NetworkError when it ends as if it were done and is not whole", async () => {
    const short = fileInPieces();
    const full = fileInPieces();
    const { client } = setup([() => short.answer(), () => full.answer()]);
    const isWhole = vi.fn(() => false);
    const cutOff = client
      .take(route, scope, { ...options, isWhole })
      .catch((error: unknown) => error);
    short.send(bytes(1, 2));
    await vi.waitFor(() => {
      expect(short.taken()).toBe(true);
    });
    // Only its end can say so.
    expect(isWhole).not.toHaveBeenCalled();
    short.end();
    const error = await cutOff;
    expect(error).toBeInstanceOf(NetworkError);
    expect(traceIdOf(error)).toBe("req-1");

    const whole = client.take(route, scope, {
      ...options,
      isWhole: () => true,
    });
    full.send(bytes(1, 2));
    full.end();
    expect((await whole).size).toBe(2);
  });

  it("ends with the caller's signal", async () => {
    const file = fileInPieces();
    const client = taking(file.answer);
    const mine = new AbortController();
    const whole = client.take(route, scope, {
      ...options,
      signal: mine.signal,
    });
    file.send(bytes(1));
    mine.abort();
    await expect(whole).rejects.toBeInstanceOf(NetworkError);
  });

  describe("waits", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it("with no limit on the whole of it", async () => {
      const limit = vi.spyOn(AbortSignal, "timeout");
      try {
        const file = fileInPieces();
        const whole = taking(file.answer).take(route, scope, options);
        file.send(bytes(1));
        file.end();
        await whole;
        expect(limit).not.toHaveBeenCalled();
      } finally {
        limit.mockRestore();
      }
    });

    it("for as long as something comes, and no longer than a minute and a bit for the next piece", async () => {
      const file = fileInPieces();
      const ended = vi.fn();
      const whole = taking(file.answer)
        .take(route, scope, options)
        .catch((error: unknown) => error)
        .finally(ended);
      for (let piece = 0; piece < 4; piece += 1) {
        await vi.advanceTimersByTimeAsync(64_000);
        file.send(bytes(piece));
      }
      await vi.advanceTimersByTimeAsync(64_999);
      expect(ended).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(ended).toHaveBeenCalled();
      expect(await whole).toBeInstanceOf(NetworkError);
    });

    it("no longer than that for the first one either", async () => {
      const ended = vi.fn();
      const whole = taking(
        ({ signal }) =>
          new Promise((_resolve, reject) => {
            signal?.addEventListener("abort", () => {
              reject(signal.reason as Error);
            });
          }),
      )
        .take(route, scope, { ...options, silenceMs: 1_000 })
        .catch((error: unknown) => error)
        .finally(ended);
      await vi.advanceTimersByTimeAsync(999);
      expect(ended).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(await whole).toBeInstanceOf(NetworkError);
    });

    it("for nothing more once it is over", async () => {
      const file = fileInPieces();
      const whole = taking(file.answer).take(route, scope, options);
      file.send(bytes(1));
      file.end();
      await whole;
      expect(vi.getTimerCount()).toBe(0);
    });
  });
});
