import { setImmediate } from "node:timers/promises";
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
  readonly signal: unknown;
}
/** An error stands for an app that cannot be reached. */
type Reply = (request: Request) => Response | Error | undefined;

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
  /** What was asked and how long was waited, in the order in which each was over. */
  const story: string[] = [];
  let signIns = 0;
  const send: typeof fetch = (input, init) => {
    const url = z.string().parse(input);
    expect(url.startsWith(`${BASE}/api/v1/`)).toBe(true);
    const request = {
      what: `${init?.method ?? "GET"} ${url.slice(`${BASE}/api/v1`.length)}`,
      headers: new Headers(init?.headers),
      body: init?.body,
      signal: init?.signal,
    };
    requests.push(request);
    story.push(request.what);
    const answer = reply(request);
    if (answer instanceof Error) return Promise.reject(answer);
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
  const wait = async (ms: number): Promise<void> => {
    waits.push(ms);
    await setImmediate();
    story.push(`waited ${String(ms)}`);
  };
  const app = new SparkApp({ base: BASE, send, wait });
  return { app, requests, waits, story };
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

  it("is nobody when the app lets them not in", async () => {
    const { app } = appOf(() => refused(403, "DEMO_MODE_DISABLED"));
    await expect(app.as("SUPPORT")).rejects.toThrow("403 DEMO_MODE_DISABLED");
  });

  it("sits at a desk with colleagues of every role", async () => {
    const { app } = appOf();
    const desk = await app.deskOf("SUPPORT");
    expect(desk.asker).toBe(await app.as("SUPPORT"));
    expect(await desk.as("FINANCE")).toBe(await app.as("FINANCE"));
    const colleague = await desk.another();
    expect(colleague).not.toBe(desk.asker);
    expect(colleague).not.toBe(await app.as("FINANCE"));
  });

  it("keeps their own cookies, and sends the CSRF token with what they write", async () => {
    const { app, requests } = appOf(({ what }) =>
      what === "POST /spark/conversations" ? json(conversation) : undefined,
    );
    const one = await app.as("SUPPORT");
    const other = await app.another("SUPPORT");
    await one.has("/orders");
    await other.talk([]);
    const [signIn, , read, write] = requests;
    // There is no token before the sign-in has answered.
    expect(signIn?.headers.get("X-CSRF-Token")).toBeNull();
    expect(signIn?.headers.get("Content-Type")).toBe("application/json");
    expect(read?.headers.get("Cookie")).toBe("op_access=a1; op_csrf=c1==");
    expect(read?.headers.get("X-CSRF-Token")).toBeNull();
    expect(write?.headers.get("Cookie")).toBe("op_access=a2; op_csrf=c2==");
    expect(write?.headers.get("X-CSRF-Token")).toBe("c2==");
    expect(write?.body).toBe("{}");
    expect(write?.signal).toBeInstanceOf(AbortSignal);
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

  it("signs in once more when their sign-in has ended, and sends the same again", async () => {
    const ended = [refused(401, "SESSION_EXPIRED")];
    const { app, requests, story } = appOf(({ what }) => {
      if (what === "POST /spark/conversations") {
        return ended.shift() ?? json(conversation, 201);
      }
      if (what !== "POST /auth/refresh") return undefined;
      const renewed = json({ data: {} });
      renewed.headers.append("Set-Cookie", "op_access=a9; HttpOnly; Path=/");
      renewed.headers.append("Set-Cookie", "op_csrf=c9; Path=/");
      return renewed;
    });
    await (await app.as("SUPPORT")).talk([]);
    expect(story).toEqual([
      "POST /auth/demo-login",
      "POST /spark/conversations",
      "POST /auth/refresh",
      "POST /spark/conversations",
    ]);
    const [, first, renewal, again] = requests;
    expect(renewal?.headers.get("Cookie")).toBe("op_access=a1; op_csrf=c1==");
    expect(renewal?.headers.get("X-CSRF-Token")).toBe("c1==");
    expect(again?.headers.get("Cookie")).toBe("op_access=a9; op_csrf=c9");
    expect(again?.headers.get("X-CSRF-Token")).toBe("c9");
    expect(again?.body).toBe(first?.body);
  });

  it("is turned away when their sign-in cannot be renewed, or ends again at once", async () => {
    for (const renewal of [
      () => refused(401, "DEMO_RESET"),
      () => json({ data: {} }),
    ]) {
      const { app, story } = appOf(({ what }) => {
        if (what === "GET /orders") return refused(401, "SESSION_EXPIRED");
        return what === "POST /auth/refresh" ? renewal() : undefined;
      });
      const support = await app.as("SUPPORT");
      await expect(support.has("/orders")).rejects.toThrow(
        "GET /orders was refused (401 SESSION_EXPIRED)",
      );
      expect(story.filter((what) => what.endsWith("/refresh"))).toHaveLength(1);
      expect(story.length).toBeLessThanOrEqual(4);
    }
  });

  it("has nothing to renew when the sign-in itself is refused", async () => {
    const { app, story } = appOf(() => refused(401, "INVALID_CREDENTIALS"));
    await expect(app.as("SUPPORT")).rejects.toThrow("401 INVALID_CREDENTIALS");
    expect(story).toEqual(["POST /auth/demo-login"]);
  });

  it("waits as long as the app asks, and not at all when it names no time", async () => {
    const replies = [
      json({}, 429, { "Retry-After": "7" }),
      json({}, 429, { "Retry-After": "2" }),
      // Said beside an answer, it is no reason to ask again.
      json({ data: 1 }, 200, { "Retry-After": "5" }),
      refused(429, "RATE_LIMITED"),
    ];
    const { app, waits, story } = appOf(({ what }) =>
      what === "GET /orders" ? replies.shift() : undefined,
    );
    const support = await app.as("SUPPORT");
    expect(await support.has("/orders")).toBe(true);
    expect(story.slice(1)).toEqual([
      "GET /orders",
      "waited 8000",
      "GET /orders",
      "waited 3000",
      "GET /orders",
    ]);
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
    const { app, requests, story } = reading(
      "UPLOADED",
      "READING",
      "CLASSIFYING",
      "EXTRACTING",
      "NEEDS_REVIEW",
    );
    const support = await app.as("SUPPORT");
    expect(await support.upload("a b.pdf", bytes)).toBe(ID);
    const look = `GET /documents/${ID}`;
    const again = ["waited 500", look];
    expect(story.slice(1)).toEqual([
      "POST /documents",
      look,
      ...[again, again, again, again].flat(),
    ]);
    // It is taken back at the end of the run.
    await app.tidy();
    expect(story.at(-1)).toBe(`DELETE /documents/${ID}`);
    const [, sent] = requests;
    expect(sent?.body).toBe(bytes);
    expect(sent?.headers.get("Content-Type")).toBe("application/pdf");
    expect(sent?.headers.get("X-File-Name")).toBe("a%20b.pdf");
    expect(sent?.headers.get("X-Synthetic-Attested")).toBe("true");
  });

  it("that the app could not read leaves its question unasked", async () => {
    for (const [status, why, minutes] of [
      ["FAILED", "the upload ended as FAILED", 0],
      ["READING", "the upload was still being read after five minutes", 5],
    ] as const) {
      const { app, waits } = reading(status);
      const support = await app.as("SUPPORT");
      const upload = support.upload("a.pdf", bytes);
      await expect(upload, status).rejects.toThrow(DoesNotFit);
      await expect(upload, status).rejects.toThrow(why);
      const waited = waits.reduce((all, ms) => all + ms, 0);
      expect(waited, status).toBe(minutes * 60_000);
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

  it("keeps of an answer what a person sees, and nothing else", async () => {
    const answer = {
      status: "OK",
      text: "One",
      sources: [{ kind: "order", id: "SO-0051", label: "SO-0051" }],
      opens: [{ place: "order", id: "SO-0051", tab: "documents" }],
      steps: [{ tool: "get_order", status: "ran" }],
      errorCode: null,
    };
    const more = { ...answer, id: ID, provider: null };
    const { app } = appOf(talking([json({ data: { answer: more } }, 201)]));
    const support = await app.as("SUPPORT");
    expect(await support.talk(["a"])).toEqual([answer]);
  });

  it("is put away at the end, and what stays is named", async () => {
    let status = 409;
    const { app } = appOf((request) => {
      if (request.what !== `DELETE /spark/conversations/${ID}`) {
        return talking([answered("One")])(request);
      }
      return status === 0
        ? new Error("the app is gone")
        : new Response(null, { status });
    });
    await (await app.as("SUPPORT")).talk(["a"]);
    expect(await app.tidy()).toEqual([`/spark/conversations/${ID}`]);
    status = 0;
    expect(await app.tidy()).toEqual([`/spark/conversations/${ID}`]);
    status = 204;
    expect(await app.tidy()).toEqual([]);
    // Nothing is left to put away, so nothing is asked for a second time.
    status = 500;
    expect(await app.tidy()).toEqual([]);
  });
});
