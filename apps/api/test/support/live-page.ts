import { LIVE_PATH, liveChangeSchema, type LiveList } from "@orderpilot/shared";
import { API, type Browser } from "./auth.js";
import type { TestApp } from "./test-app.js";

/** One open page, as a browser holds it: the request, and everything the answer has said. */
export interface LivePage {
  readonly status: number;
  readonly headers: Headers;
  /** The bytes so far, as text. */
  readonly said: () => string;
  /** Every list named so far, in the order it came. */
  readonly told: () => LiveList[];
  /** Resolves when the server ends the answer. */
  readonly ended: Promise<void>;
  /** The person leaves. */
  readonly leave: () => void;
}

/** A page is only told over a real connection: supertest waits for the end of an answer. */
export async function listen(t: TestApp): Promise<void> {
  await t.app.listen(0, "127.0.0.1");
}

export async function openLivePage(
  t: TestApp,
  browser: Browser | null,
  method: "GET" | "HEAD" = "GET",
): Promise<LivePage> {
  const url = `${await t.app.getUrl()}${API}${LIVE_PATH}`;
  const left = new AbortController();
  const response = await fetch(url, {
    method,
    headers: browser ? { Cookie: browser.cookieHeader(url) } : {},
    signal: left.signal,
  });
  let text = "";
  const read = async (): Promise<void> => {
    if (!response.body) return;
    const decoder = new TextDecoder();
    for await (const chunk of response.body) {
      text += decoder.decode(chunk as Uint8Array, { stream: true });
    }
  };
  const ended = read();
  // Leaving is not a failure of the test.
  ended.catch(() => undefined);
  return {
    status: response.status,
    headers: response.headers,
    said: () => text,
    told: () =>
      text
        .split("\n\n")
        .filter((event) => event.startsWith("data: "))
        .flatMap(
          (event) => liveChangeSchema.parse(JSON.parse(event.slice(6))).lists,
        ),
    ended,
    leave: () => {
      left.abort();
    },
  };
}
