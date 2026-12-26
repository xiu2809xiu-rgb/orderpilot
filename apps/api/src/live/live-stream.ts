import type { LiveList } from "@orderpilot/shared";
import type { AuthContext } from "../auth/auth-context.js";

/** A burst of changes, such as a document being read, becomes one message. */
export const GATHER_MS = 250;

/** A sign of life. nginx gives up on an answer that says nothing for 60 seconds. */
export const SIGN_OF_LIFE_MS = 25_000;

/** A page that has stopped reading is let go before its messages pile up here. */
export const MOST_UNREAD_BYTES = 64 * 1024;

/** The answer of the page's request, which stays open. */
export interface OpenAnswer {
  /** Bytes written that the other side has not taken yet. */
  readonly writableLength: number;
  write(text: string): unknown;
  end(): unknown;
  destroy(): unknown;
}

/**
 * One open page. It is told the names of the lists that changed, of those it
 * may read, a moment after the first of them.
 *
 * It ends with the access token it was opened with, so the page comes back
 * through the sign-in check at least that often.
 */
export class LiveStream {
  private readonly changed = new Set<LiveList>();
  /** The lists the person may read. Not known until the stream starts. */
  private allowed: ReadonlySet<LiveList> | undefined;
  private ended = false;
  private gathering: NodeJS.Timeout | undefined;
  private signsOfLife: NodeJS.Timeout | undefined;
  private expiry: NodeJS.Timeout | undefined;

  constructor(
    readonly auth: AuthContext,
    private readonly answer: OpenAnswer,
    /** Called once, however the stream ends. */
    private readonly onEnd: () => void,
  ) {}

  /** Starts telling the page, with what has changed since the stream was made. */
  start(allowed: ReadonlySet<LiveList>, now: Date): void {
    if (this.ended) {
      this.answer.end();
      return;
    }
    this.allowed = allowed;
    this.write(": open\n\n");
    this.signsOfLife = setInterval(() => {
      this.write(": still here\n\n");
    }, SIGN_OF_LIFE_MS).unref();
    this.expiry = setTimeout(
      () => {
        this.end();
      },
      Math.max(0, this.auth.expiresAt.getTime() - now.getTime()),
    ).unref();
    this.gather();
  }

  tell(lists: Iterable<LiveList>): void {
    if (this.ended) return;
    for (const list of lists) this.changed.add(list);
    this.gather();
  }

  end(): void {
    if (!this.stop()) return;
    if (this.allowed !== undefined) this.answer.end();
  }

  private gather(): void {
    if (this.allowed === undefined || this.changed.size === 0) return;
    this.gathering ??= setTimeout(() => {
      this.gathering = undefined;
      const lists = [...this.changed].filter((list) => this.allowed?.has(list));
      this.changed.clear();
      if (lists.length > 0) {
        this.write(`data: ${JSON.stringify({ lists })}\n\n`);
      }
    }, GATHER_MS).unref();
  }

  private write(text: string): void {
    if (this.answer.writableLength > MOST_UNREAD_BYTES) {
      // end() would wait for a page that reads nothing.
      if (this.stop()) this.answer.destroy();
      return;
    }
    this.answer.write(text);
  }

  /** False when it had already ended. */
  private stop(): boolean {
    if (this.ended) return false;
    this.ended = true;
    clearTimeout(this.gathering);
    clearInterval(this.signsOfLife);
    clearTimeout(this.expiry);
    this.onEnd();
    return true;
  }
}
