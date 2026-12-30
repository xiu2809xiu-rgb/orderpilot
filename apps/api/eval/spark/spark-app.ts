import {
  COOKIES,
  dataEnvelope,
  DOCUMENT_HEADERS,
  documentViewSchema,
  errorEnvelopeSchema,
  HEADERS,
  sparkConversationSchema,
  sparkMessageSchema,
  type DocumentStatus,
  type Role,
} from "@orderpilot/shared";
import { z } from "zod";
import type { JudgedAnswer } from "./answer-checks.js";
import {
  DoesNotFit,
  mustFit,
  type Desk,
  type SignedIn,
} from "./spark-question.js";

// The people of a run. Each is a demo sign-in at the running app, over HTTP and
// with its own cookies, as a browser would be. So every rule of the app holds
// for them: the limits, the masking, the refusals and the audit trail.

const ROOT = "/api/v1";
const DEMO_LOGIN = "/auth/demo-login";
const RENEWAL = "/auth/refresh";
const CONVERSATIONS = "/spark/conversations";
const DOCUMENTS = "/documents";

// Of what the app answers, only what a run needs.
const uploadSchema = dataEnvelope(
  documentViewSchema.pick({ id: true, status: true }),
);
const conversationSchema = dataEnvelope(
  sparkConversationSchema.pick({ id: true }),
);
const answeredSchema = dataEnvelope(
  z.object({
    answer: sparkMessageSchema.pick({
      status: true,
      text: true,
      sources: true,
      opens: true,
      steps: true,
      errorCode: true,
    }),
  }),
);

/** A model may take a while, above all when it looks several things up. */
const ANSWER_WITHIN_MS = 5 * 60_000;
const LOOK_AGAIN_MS = 500;
const READ_WITHIN_LOOKS = 600;
/** Each wait is as long as the app asks for, so one is enough and more mean that something is wrong. */
const MOST_WAITS = 5;
const SIGN_IN_AGAIN = 401;
const STILL_READING: readonly DocumentStatus[] = [
  "UPLOADED",
  "READING",
  "CLASSIFYING",
  "EXTRACTING",
];

/** The app refused something that a run cannot go on without. */
export class AppRefused extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    what: string,
  ) {
    super(`${what} was refused (${String(status)} ${code})`);
  }
}

export interface Connection {
  /** Such as "http://localhost:3000". */
  readonly base: string;
  readonly send: typeof fetch;
  readonly wait: (ms: number) => Promise<void>;
}

interface Sent {
  readonly json?: unknown;
  readonly bytes?: Uint8Array;
  readonly headers?: Readonly<Record<string, string>>;
}

/** Somebody who can talk to Spark. */
export interface Asker extends SignedIn {
  /** One conversation: each of these is said once the last one has its answer. */
  talk(says: readonly string[]): Promise<JudgedAnswer[]>;
}

/** One person who is signed in, and what they left behind in the app. */
export class AppSession implements Asker {
  readonly #cookies = new Map<string, string>();
  /** The path of everything this person made, for the end of the run. */
  readonly #made = new Set<string>();

  private constructor(private readonly app: Connection) {}

  static async signIn(app: Connection, role: Role): Promise<AppSession> {
    const session = new AppSession(app);
    await session.#ok("POST", DEMO_LOGIN, { json: { role } });
    return session;
  }

  async read<T>(path: string, shape: z.ZodType<T>): Promise<T> {
    return shape.parse(await (await this.#ok("GET", path)).json());
  }

  async has(path: string): Promise<boolean> {
    const response = await this.#send("GET", path);
    if (response.status !== 404 && !response.ok) {
      throw await refusalOf(response, `GET ${path}`);
    }
    return response.ok;
  }

  async upload(name: string, content: Uint8Array): Promise<string> {
    const { data } = await this.#post(DOCUMENTS, uploadSchema, {
      bytes: content,
      headers: {
        "Content-Type": "application/pdf",
        [DOCUMENT_HEADERS.fileName]: encodeURIComponent(name),
        [DOCUMENT_HEADERS.syntheticAttested]: "true",
      },
    });
    const path = `${DOCUMENTS}/${data.id}`;
    this.#made.add(path);
    const status = await this.#onceRead(path);
    mustFit(status === "NEEDS_REVIEW", `the upload ended as ${status}`);
    return data.id;
  }

  async talk(says: readonly string[]): Promise<JudgedAnswer[]> {
    const started = await this.#post(CONVERSATIONS, conversationSchema, {
      json: {},
    });
    const path = `${CONVERSATIONS}/${started.data.id}`;
    this.#made.add(path);
    const answers: JudgedAnswer[] = [];
    for (const question of says) {
      const { data } = await this.#post(`${path}/messages`, answeredSchema, {
        json: { question },
      });
      answers.push(data.answer);
      // What comes next would follow on from nothing.
      if (data.answer.status !== "OK") break;
    }
    return answers;
  }

  /** Deletes the uploads and puts the conversations away. Returns what the app would not take back. */
  async tidy(): Promise<string[]> {
    const left: string[] = [];
    for (const path of this.#made) {
      const gone = await this.#send("DELETE", path).then(
        ({ ok }) => ok,
        () => false,
      );
      if (gone) this.#made.delete(path);
      else left.push(path);
    }
    return left;
  }

  async #onceRead(path: string): Promise<DocumentStatus> {
    for (let look = 0; look < READ_WITHIN_LOOKS; look += 1) {
      const { data } = await this.read(path, uploadSchema);
      if (!STILL_READING.includes(data.status)) return data.status;
      await this.app.wait(LOOK_AGAIN_MS);
    }
    throw new DoesNotFit("the upload was still being read after five minutes");
  }

  async #post<T>(path: string, shape: z.ZodType<T>, sent: Sent): Promise<T> {
    return shape.parse(await (await this.#ok("POST", path, sent)).json());
  }

  async #ok(method: string, path: string, sent?: Sent): Promise<Response> {
    const response = await this.#send(method, path, sent);
    if (!response.ok) throw await refusalOf(response, `${method} ${path}`);
    return response;
  }

  /** Asked to wait, it waits and asks again. A limit for the whole day names no time to wait. */
  async #send(
    method: string,
    path: string,
    sent: Sent = {},
  ): Promise<Response> {
    for (let waits = 0; ; waits += 1) {
      const response = await this.#signedIn(method, path, sent);
      const after = Number(response.headers.get("Retry-After") ?? Number.NaN);
      const mayWait = !Number.isNaN(after) && waits < MOST_WAITS;
      if (response.status !== 429 || !mayWait) return response;
      await response.body?.cancel();
      await this.app.wait((after + 1) * 1000);
    }
  }

  /**
   * A sign-in ends after a quarter of an hour, and a real AI may need longer
   * for all the questions. It is renewed as the web does it, and the request is
   * sent once more. To the app it stays the same sign-in, which its uploads and
   * its conversations belong to.
   */
  async #signedIn(method: string, path: string, sent: Sent): Promise<Response> {
    const response = await this.#once(method, path, sent);
    if (response.status !== SIGN_IN_AGAIN || path === DEMO_LOGIN) {
      return response;
    }
    const renewed = await this.#once("POST", RENEWAL, {});
    await renewed.body?.cancel();
    if (!renewed.ok) return response;
    await response.body?.cancel();
    return this.#once(method, path, sent);
  }

  async #once(method: string, path: string, sent: Sent): Promise<Response> {
    const headers = new Headers(sent.headers);
    headers.set(
      "Cookie",
      [...this.#cookies].map(([name, value]) => `${name}=${value}`).join("; "),
    );
    const csrf = this.#cookies.get(COOKIES.csrf);
    if (method !== "GET" && csrf !== undefined) headers.set(HEADERS.csrf, csrf);
    if (sent.json !== undefined)
      headers.set("Content-Type", "application/json");
    const response = await this.app.send(`${this.app.base}${ROOT}${path}`, {
      method,
      headers,
      body: sent.json === undefined ? sent.bytes : JSON.stringify(sent.json),
      signal: AbortSignal.timeout(ANSWER_WITHIN_MS),
    });
    for (const line of response.headers.getSetCookie()) {
      const [pair = ""] = line.split(";");
      const at = pair.indexOf("=");
      this.#cookies.set(pair.slice(0, at), pair.slice(at + 1));
    }
    return response;
  }
}

async function refusalOf(
  response: Response,
  what: string,
): Promise<AppRefused> {
  const body: unknown = await response.json().catch(() => null);
  const envelope = errorEnvelopeSchema.safeParse(body);
  const code = envelope.success ? envelope.data.error.code : "no reason given";
  return new AppRefused(response.status, code, what);
}

export interface AskingDesk extends Desk {
  readonly asker: Asker;
}

/** The running app, and everybody of this run who is signed in to it. */
export class SparkApp {
  readonly #people = new Map<Role, Promise<AppSession>>();
  readonly #everybody: AppSession[] = [];

  constructor(private readonly app: Connection) {}

  /** The one person of this role, signed in the first time they are needed. */
  as(role: Role): Promise<AppSession> {
    const known = this.#people.get(role) ?? this.another(role);
    this.#people.set(role, known);
    return known;
  }

  /** Another person of this role. */
  async another(role: Role): Promise<AppSession> {
    const session = await AppSession.signIn(this.app, role);
    this.#everybody.push(session);
    return session;
  }

  async deskOf(role: Role): Promise<AskingDesk> {
    return {
      asker: await this.as(role),
      as: (other) => this.as(other),
      another: () => this.another(role),
    };
  }

  async tidy(): Promise<string[]> {
    const left: string[] = [];
    for (const session of this.#everybody) left.push(...(await session.tidy()));
    return left;
  }
}
