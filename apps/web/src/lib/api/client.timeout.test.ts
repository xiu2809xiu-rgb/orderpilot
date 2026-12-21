import { describe, expect, it } from "vitest";
import { ApiClient } from "./client";
import { NetworkError } from "./errors";

/** A fetch that answers after `delayMs`, and gives up when its signal aborts, as the real one does. */
function slowFetch(delayMs: number): typeof fetch {
  return ((_url: string, init: RequestInit) =>
    new Promise<Response>((resolve, reject) => {
      const timer = setTimeout(() => {
        resolve(new Response(JSON.stringify({ ok: true })));
      }, delayMs);
      init.signal?.addEventListener("abort", () => {
        clearTimeout(timer);
        reject(new DOMException("aborted", "AbortError"));
      });
    })) as unknown as typeof fetch;
}

function clientWith(delayMs: number, timeoutMs: number): ApiClient {
  return new ApiClient({
    fetch: slowFetch(delayMs),
    readCookie: () => undefined,
    newRequestId: () => "req-1",
    timeoutMs,
  });
}

// Real timers on purpose: AbortSignal.timeout is native and fake timers do not move it.
describe("ApiClient waiting for an answer", () => {
  it("cuts a call off at the client's limit", async () => {
    const client = clientWith(150, 30);
    await expect(
      client.request({ method: "GET", url: "/api/v1/slow" }),
    ).rejects.toBeInstanceOf(NetworkError);
  });

  it("waits as long as the call asks for, past the client's limit", async () => {
    const client = clientWith(80, 20);
    await expect(
      client.request({ method: "GET", url: "/api/v1/slow", timeoutMs: 1000 }),
    ).resolves.toEqual({ ok: true });
  });

  it("still ends a call that outlasts its own longer limit", async () => {
    const client = clientWith(300, 20);
    await expect(
      client.request({ method: "GET", url: "/api/v1/slow", timeoutMs: 60 }),
    ).rejects.toBeInstanceOf(NetworkError);
  });
});
