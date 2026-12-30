import { EventEmitter } from "node:events";
import { Logger } from "@nestjs/common";
import type { LiveList } from "@orderpilot/shared";
import type { Response } from "express";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthContext } from "../auth/auth-context.js";
import { SystemClock } from "../common/clock.js";
import { DomainError } from "../common/domain-error.js";
import type { TableName } from "../database/prisma.service.js";
import type { MetricsService } from "../telemetry/metrics.service.js";
import type { LiveAccess } from "./live-access.js";
import type { LiveChannel, LiveListener } from "./live-channel.js";
import { GATHER_MS } from "./live-stream.js";
import {
  LiveStreams,
  MOST_PER_ACCOUNT,
  MOST_PER_SESSION,
  MOST_STREAMS,
  STREAM_HEADERS,
} from "./live-streams.js";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** An answer that keeps what it is given, and closes as a real one does. */
class FakeAnswer extends EventEmitter {
  readonly writableLength = 0;
  code = 0;
  headers: Record<string, string> = {};
  flushed = false;
  over = false;
  /** Whether the page has left, as Node keeps it. */
  destroyed = false;
  readonly written: string[] = [];

  status(code: number): this {
    this.code = code;
    return this;
  }
  set(headers: Record<string, string>): this {
    this.headers = headers;
    return this;
  }
  flushHeaders(): void {
    this.flushed = true;
  }
  write(text: string): void {
    this.written.push(text);
  }
  end(): void {
    this.over = true;
    this.emit("close");
  }
  destroy(): void {
    this.end();
  }
  /** What the page has been told, one array for each message. */
  get told(): LiveList[][] {
    return this.written
      .filter((text) => text.startsWith("data: "))
      .map(
        (text) => (JSON.parse(text.slice(6)) as { lists: LiveList[] }).lists,
      );
  }
}

function person(sessionId = "session-1", id = "person-1"): AuthContext {
  return {
    user: {
      id,
      email: "support@example.test",
      displayName: "Sample Support",
      role: "SUPPORT",
    },
    demo: true,
    sessionId,
    expiresAt: new Date(Date.now() + 15 * 60_000),
  };
}

function setup() {
  let listener: LiveListener | undefined;
  const channel = {
    onChange: (one: LiveListener) => {
      listener = one;
    },
    hearsOthers: vi.fn(() => Promise.resolve(true)),
  };
  const signedOut = new Set<string>();
  const access = {
    listsFor: vi.fn(() =>
      Promise.resolve(new Set<LiveList>(["orders", "documents"])),
    ),
    stillSignedIn: vi.fn((people: readonly AuthContext[]) =>
      Promise.resolve(
        new Set(people.filter((one) => !signedOut.has(one.sessionId))),
      ),
    ),
  };
  const setLiveStreams = vi.fn<(open: number) => void>();
  const streams = new LiveStreams(
    channel as unknown as LiveChannel,
    access as unknown as LiveAccess,
    { setLiveStreams } as unknown as MetricsService,
    new SystemClock(),
  );
  streams.onModuleInit();
  const open = async (auth = person()) => {
    const answer = new FakeAnswer();
    await streams.open(auth, answer as unknown as Response);
    return answer;
  };
  const written = (...tables: TableName[]) =>
    listener?.written(new Set(tables));
  const lost = () => listener?.lost();
  const openNow = () => setLiveStreams.mock.lastCall?.[0] ?? 0;
  return { streams, channel, access, signedOut, open, written, lost, openNow };
}

async function refusalOf(work: Promise<unknown>): Promise<string> {
  try {
    await work;
  } catch (error) {
    if (error instanceof DomainError) return error.code;
    throw error;
  }
  return "none";
}

describe("LiveStreams.open", () => {
  it("answers 200 with headers that no proxy on the way holds back, at once", async () => {
    const { open } = setup();
    const answer = await open();
    expect(answer.code).toBe(200);
    expect(answer.headers).toBe(STREAM_HEADERS);
    expect(STREAM_HEADERS).toEqual({
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      "X-Accel-Buffering": "no",
    });
    expect(answer.flushed).toBe(true);
    expect(answer.over).toBe(false);
  });

  it("tells every open page of a change, by the lists it may read", async () => {
    const { open, written } = setup();
    const [one, other] = [await open(), await open(person("session-2"))];
    written("SalesOrder", "User");
    await vi.advanceTimersByTimeAsync(GATHER_MS);
    expect(one.told).toEqual([["orders"]]);
    expect(other.told).toEqual([["orders"]]);
  });

  it("refuses when this process does not hear the others, and writes nothing", async () => {
    const { streams, channel, openNow } = setup();
    channel.hearsOthers.mockResolvedValue(false);
    const answer = new FakeAnswer();
    expect(
      await refusalOf(streams.open(person(), answer as unknown as Response)),
    ).toBe("UPSTREAM_UNAVAILABLE");
    expect(answer.flushed).toBe(false);
    expect(answer.over).toBe(false);
    expect(openNow()).toBe(0);
  });

  it("refuses a person who signed out while the page was being let in", async () => {
    const { open, signedOut, openNow } = setup();
    signedOut.add("session-1");
    expect(await refusalOf(open())).toBe("SESSION_EXPIRED");
    expect(openNow()).toBe(0);
  });

  it("closes a page whose rights changed after they were read and before it was let in", async () => {
    const { streams, access, written } = setup();
    let answerRights: (lists: Set<LiveList>) => void = () => undefined;
    access.listsFor.mockReturnValueOnce(
      new Promise((resolve) => {
        answerRights = resolve;
      }),
    );
    const answer = new FakeAnswer();
    const opening = streams.open(person(), answer as unknown as Response);
    await vi.advanceTimersByTimeAsync(0);
    written("RolePermission");
    answerRights(new Set<LiveList>(["orders"]));
    await opening;
    expect(answer.over).toBe(true);
    expect(answer.written).toEqual([]);
  });

  it("lets the oldest page of a browser go when that browser opens too many", async () => {
    const { open, openNow } = setup();
    const other = await open(person("session-2"));
    const own: FakeAnswer[] = [];
    for (let n = 0; n <= MOST_PER_SESSION; n += 1) own.push(await open());
    expect(own.map((answer) => answer.over)).toEqual([
      true,
      ...Array.from({ length: MOST_PER_SESSION }, () => false),
    ]);
    expect(other.over).toBe(false);
    expect(openNow()).toBe(MOST_PER_SESSION + 1);
  });

  it("opens nothing for a page that left while the guards were at work, and lets no other one go for it", async () => {
    const { streams, access, open, openNow } = setup();
    const own: FakeAnswer[] = [];
    for (let n = 0; n < MOST_PER_SESSION; n += 1) own.push(await open());
    access.listsFor.mockClear();
    const answer = new FakeAnswer();
    answer.destroyed = true;
    await streams.open(person(), answer as unknown as Response);
    expect(answer.flushed).toBe(false);
    expect(access.listsFor).not.toHaveBeenCalled();
    expect(openNow()).toBe(MOST_PER_SESSION);
    expect(own.some((page) => page.over)).toBe(false);
  });

  it("refuses the page after the last one it has room for", async () => {
    const { open } = setup();
    for (let n = 0; n < MOST_STREAMS; n += 1) {
      await open(person(`session-${String(n)}`, `person-${String(n)}`));
    }
    expect(await refusalOf(open(person("one-more", "one-more")))).toBe(
      "UPSTREAM_UNAVAILABLE",
    );
  });

  it("refuses an account that has its share already, however often it signed in, and still takes the others", async () => {
    const { open, openNow } = setup();
    for (let n = 0; n < MOST_PER_ACCOUNT; n += 1) {
      await open(person(`session-${String(n % 10)}`));
    }
    expect(openNow()).toBe(MOST_PER_ACCOUNT);
    expect(await refusalOf(open(person("one-more")))).toBe(
      "UPSTREAM_UNAVAILABLE",
    );
    expect(openNow()).toBe(MOST_PER_ACCOUNT);
    const other = await open(person("session-1", "person-2"));
    expect(other.over).toBe(false);
  });

  it("takes a browser that has its share of pages even when the account has too: its oldest one makes room", async () => {
    const { open, openNow } = setup();
    const oldest = await open();
    for (let n = 1; n < MOST_PER_ACCOUNT; n += 1) {
      const browser = n < MOST_PER_SESSION ? 1 : 2 + (n % 7);
      await open(person(`session-${String(browser)}`));
    }
    expect(openNow()).toBe(MOST_PER_ACCOUNT);
    const next = await open();
    expect(oldest.over).toBe(true);
    expect(next.over).toBe(false);
    expect(openNow()).toBe(MOST_PER_ACCOUNT);
  });

  it("forgets a page that has gone", async () => {
    const { open, openNow, written } = setup();
    const answer = await open();
    expect(openNow()).toBe(1);
    answer.emit("close");
    expect(openNow()).toBe(0);
    written("SalesOrder");
    await vi.advanceTimersByTimeAsync(GATHER_MS);
    expect(answer.told).toEqual([]);
  });
});

describe("LiveStreams, when something changes for the person", () => {
  it("ends the pages of a sign-in that was ended, and leaves the others", async () => {
    const { open, written, signedOut } = setup();
    const [gone, kept] = [await open(), await open(person("session-2"))];
    signedOut.add("session-1");
    written("RefreshToken");
    await vi.advanceTimersByTimeAsync(0);
    expect(gone.over).toBe(true);
    expect(kept.over).toBe(false);
  });

  it("ends every page when the rights of a role changed: each comes back through the guards", async () => {
    const { open, written } = setup();
    const answers = [await open(), await open(person("session-2"))];
    written("RolePermission", "AuditEvent");
    expect(answers.map((answer) => answer.over)).toEqual([true, true]);
  });

  it("ends every page when this process no longer hears the others", async () => {
    const { open, lost } = setup();
    const answer = await open();
    lost();
    expect(answer.over).toBe(true);
  });

  it("looks at the sign-ins once more, and only once, when several change during a look", async () => {
    const { open, written, access, signedOut } = setup();
    const answer = await open();
    access.stillSignedIn.mockClear();
    let answerFirst: () => void = () => undefined;
    access.stillSignedIn.mockImplementationOnce(
      (people) =>
        new Promise((resolve) => {
          answerFirst = () => {
            resolve(new Set(people));
          };
        }),
    );
    written("RefreshToken");
    signedOut.add("session-1");
    written("RefreshToken");
    written("RefreshToken");
    await vi.advanceTimersByTimeAsync(0);
    expect(access.stillSignedIn).toHaveBeenCalledOnce();
    answerFirst();
    await vi.advanceTimersByTimeAsync(0);
    expect(access.stillSignedIn).toHaveBeenCalledTimes(2);
    expect(answer.over).toBe(true);
  });

  it("ends every page when the sign-ins cannot be read, and looks again the next time", async () => {
    const warn = vi
      .spyOn(Logger.prototype, "warn")
      .mockImplementation(() => undefined);
    const { open, written, access } = setup();
    const answer = await open();
    access.stillSignedIn.mockRejectedValueOnce(
      new TypeError("postgresql://secret@host"),
    );
    written("User");
    await vi.advanceTimersByTimeAsync(0);
    expect(answer.over).toBe(true);
    // The log names the kind of the error, and no more of it.
    expect(JSON.stringify(warn.mock.calls)).toContain("TypeError");
    expect(JSON.stringify(warn.mock.calls)).not.toContain("secret");
    const next = await open();
    access.stillSignedIn.mockClear();
    written("User");
    await vi.advanceTimersByTimeAsync(0);
    expect(access.stillSignedIn).toHaveBeenCalledOnce();
    expect(next.over).toBe(false);
  });

  it("asks nothing when no page is open", async () => {
    const { written, access } = setup();
    written("RefreshToken");
    await vi.advanceTimersByTimeAsync(0);
    expect(access.stillSignedIn).not.toHaveBeenCalled();
  });
});

describe("LiveStreams, when the app closes", () => {
  it("ends every page and lets no other in, so the server can close", async () => {
    const { streams, open } = setup();
    const answer = await open();
    streams.onModuleDestroy();
    expect(answer.over).toBe(true);
    expect(await refusalOf(open())).toBe("UPSTREAM_UNAVAILABLE");
  });
});
