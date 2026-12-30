import { describe, expect, it } from "vitest";
import { z } from "zod";
import { AppRefused, SparkApp } from "./spark-app.js";
import { DoesNotFit } from "./spark-question.js";

const BASE = "http://localhost:3000";
const ID = "0198f2c8-0000-7000-8000-000000000001";

interface Request {
  /** Such as "GET /orders". */
  readonly what: string;
  readonly headers: Headers;
  readonly body: unknown;
}
type Reply = (request: Request) => Response | undefined;

const json = (body: unknown, status = 200, headers = {}): Response =>
  new Response(JSON.stringify(body), { status, headers });
const refused = (status: number, code: string): Response =>
  json(
    { error: { code, message: "No.", details: null, traceId: "t" } },
    status,
  );

/** An app that signs everybody in, and answers the rest as the test says. */
function appOf(reply: Reply = () => undefined) {
  const requests: Request[] = [];
  const waits: number[] = [];
  let signIns = 0;
  const send: typeof fetch = (input, init) => {
    const url = z.string().parse(input);
    expect(url.startsWith(`${BASE}/api/v1/`)).toBe(true);
    const request = {
      what: `${init?.method ?? "GET"} ${url.slice(`${BASE}/api/v1`.length)}`,
      headers: new Headers(init?.headers),
      body: init?.body,
    };
    requests.push(request);
    const answer = reply(request);
    if (answer !== undefined) return Promise.resolve(answer);
    if (request.what !== "POST /auth/demo-login") {
      return Promise.resolve(refused(404, "NOT_FOUND"));
    }
    signIns += 1;
    const signedIn = json({ data: {} });
    const who = String(signIns);
    signedIn.headers.append(
      "Set-Cookie",
      `op_access=a${who}; HttpOnly; Path=/`,
    );
    signedIn.headers.append("Set-Cookie", `op_csrf=c${who}==; Path=/`);
    return Promise.resolve(signedIn);
  };
  const wait = (ms: number): Promise<void> => {
    waits.push(ms);
    return Promise.resolve();
  };
  return { app: new SparkApp({ base: BASE, send, wait }), requests, waits };
}

const answered = (text: string, errorCode: string | null = null): Response => {
  const status = errorCode === null ? "OK" : "FAILED";
  const under = { sources: [], opens: [], steps: [] };
  return json({ data: { answer: { status, text, errorCode, ...under } } }, 201);
};
const conversation = { data: { id: ID } };

describe("a person of a run", () => {
  it("signs in once for each role, and again for a colleague", async () => {
    const { app, requests } = appOf();
    const support = await app.as("SUPPORT");
    expect(await app.as("SUPPORT")).toBe(support);
    expect(await app.another("SUPPORT")).not.toBe(support);
    await app.as("FINANCE");
    expect(requests.map(({ body }) => body)).toEqual([
      '{"role":"SUPPORT"}',
      '{"role":"SUPPORT"}',
      '{"role":"FINANCE"}',
    ]);
  });

  it("keeps their own cookies, and sends the CSRF token with what they write", async () => {
    const { app, requests } = appOf(({ what }) =>
      what === "POST /spark/conversations" ? json(conversation) : undefined,
    );
    const one = await app.as("SUPPORT");
    const other = await app.another("SUPPORT");
    await one.has("/orders");
    await other.talk([]);
    const [, , read, write] = requests;
    expect(read?.headers.get("Cookie")).toBe("op_access=a1; op_csrf=c1==");
    expect(read?.headers.get("X-CSRF-Token")).toBeNull();
    expect(write?.headers.get("Cookie")).toBe("op_access=a2; op_csrf=c2==");
    expect(write?.headers.get("X-CSRF-Token")).toBe("c2==");
  });

  it("knows what is not there from what it may not ask", async () => {
    const { app } = appOf(({ what }) => {
      if (what === "GET /orders/SO-0001") return json({ data: 1 });
      return what === "GET /audit" ? refused(403, "FORBIDDEN") : undefined;
    });
    const support = await app.as("SUPPORT");
    expect(await support.has("/orders/SO-0001")).toBe(true);
    expect(await support.has("/orders/SO-9999")).toBe(false);
    await expect(support.has("/audit")).rejects.toThrow(
      "GET /audit was refused (403 FORBIDDEN)",
    );
    const shape = z.object({ data: z.number() });
    expect(await support.read("/orders/SO-0001", shape)).toEqual({ data: 1 });
    await expect(support.read("/orders/SO-9999", shape)).rejects.toThrow(
      AppRefused,
    );
  });

  it("waits as long as the app asks, and not at all when it names no time", async () => {
    const replies = [
      json({}, 429, { "Retry-After": "7" }),
      json({}, 429, { "Retry-After": "2" }),
      json({ data: 1 }),
      refused(429, "RATE_LIMITED"),
    ];
    const { app, waits } = appOf(({ what }) =>
      what === "GET /orders" ? replies.shift() : undefined,
    );
    const support = await app.as("SUPPORT");
    expect(await support.has("/orders")).toBe(true);
    expect(waits).toEqual([8000, 3000]);
    await expect(support.has("/orders")).rejects.toThrow("429 RATE_LIMITED");
    expect(waits).toHaveLength(2);
  });

  it("does not wait for ever for an app that always asks for more time", async () => {
    const { app, waits } = appOf(({ what }) =>
      what === "GET /orders"
        ? json({}, 429, { "Retry-After": "1" })
        : undefined,
    );
    const support = await app.as("SUPPORT");
    await expect(support.has("/orders")).rejects.toThrow("no reason given");
    expect(waits).toHaveLength(5);
  });
});

describe("an upload", () => {
  /** The app says each of these when it is asked again, and the last one for ever. */
  const reading = (...statuses: string[]) =>
    appOf(({ what }) => {
      const document = (status?: string) => json({ data: { id: ID, status } });
      if (what === "POST /documents") return document("UPLOADED");
      if (what !== `GET /documents/${ID}`) return undefined;
      return document(statuses.length > 1 ? statuses.shift() : statuses[0]);
    });
  const bytes = new Uint8Array([1, 2]);

  it("goes in as synthetic data, and is there once the app has read it", async () => {
    const { app, requests, waits } = reading(
      "UPLOADED",
      "EXTRACTING",
      "NEEDS_REVIEW",
    );
    const support = await app.as("SUPPORT");
    expect(await support.upload("a b.pdf", bytes)).toBe(ID);
    expect(waits).toHaveLength(2);
    const [, sent] = requests;
    expect(sent?.body).toBe(bytes);
    expect(sent?.headers.get("Content-Type")).toBe("application/pdf");
    expect(sent?.headers.get("X-File-Name")).toBe("a%20b.pdf");
    expect(sent?.headers.get("X-Synthetic-Attested")).toBe("true");
  });

  it("that the app could not read leaves its question unasked", async () => {
    for (const [status, why] of [
      ["FAILED", "the upload ended as FAILED"],
      ["READING", "the upload was still being read after five minutes"],
    ] as const) {
      const { app } = reading(status);
      const support = await app.as("SUPPORT");
      const upload = support.upload("a.pdf", bytes);
      await expect(upload, status).rejects.toThrow(DoesNotFit);
      await expect(upload, status).rejects.toThrow(why);
    }
  });
});

describe("a conversation", () => {
  const talking =
    (replies: Response[]): Reply =>
    ({ what }) => {
      if (what === "POST /spark/conversations") return json(conversation, 201);
      return what.endsWith("/messages") ? replies.shift() : undefined;
    };

  it("says one thing after the other, and stops when an answer fails", async () => {
    const { app, requests } = appOf(
      talking([answered("One"), answered("", "timeout")]),
    );
    const support = await app.as("SUPPORT");
    const answers = await support.talk(["a", "b", "c"]);
    expect(answers.map(({ status }) => status)).toEqual(["OK", "FAILED"]);
    expect(requests.at(-1)?.what).toBe(
      `POST /spark/conversations/${ID}/messages`,
    );
    expect(requests.at(-1)?.body).toBe('{"question":"b"}');
  });

  it("is put away at the end, and what stays is named", async () => {
    let status = 409;
    const { app } = appOf((request) =>
      request.what === `DELETE /spark/conversations/${ID}`
        ? new Response(null, { status })
        : talking([answered("One")])(request),
    );
    await (await app.as("SUPPORT")).talk(["a"]);
    expect(await app.tidy()).toEqual([`/spark/conversations/${ID}`]);
    status = 204;
    expect(await app.tidy()).toEqual([]);
    // Nothing is left to put away, so nothing is asked for a second time.
    status = 500;
    expect(await app.tidy()).toEqual([]);
  });
});
