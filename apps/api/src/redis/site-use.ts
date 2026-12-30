import { Inject, Injectable } from "@nestjs/common";
import { withDeadline } from "../common/deadline.js";
import { RedisService } from "./redis.service.js";

const KEY = "orderpilot:in-use";

/** The site counts as in use for this long after the last request of a signed-in person. */
export const IN_USE_MS = 15 * 60_000;
/** A process writes its note this often and no more, however many requests it answers. */
export const NOTE_EVERY_MS = 60_000;
/** How long Redis may take to say it. */
export const ANSWER_WITHIN_MS = 2_000;

/**
 * Whether somebody uses the site (ADR 0112). The process that answers requests
 * notes it, and the one that runs the background jobs asks. The note is in
 * Redis, because the database is what may rest while nobody is there.
 */
@Injectable()
export class SiteUse {
  private notedAt = Number.NEGATIVE_INFINITY;

  constructor(@Inject(RedisService) private readonly redis: RedisService) {}

  /** A signed-in person has asked for something. */
  note(): void {
    const now = Date.now();
    if (now - this.notedAt < NOTE_EVERY_MS) return;
    // A command given while Redis is away would wait in memory, one for every request.
    if (!this.isReady) return;
    this.notedAt = now;
    this.redis.client.set(KEY, "1", "PX", IN_USE_MS).catch(() => {
      // The next request writes it again.
      this.notedAt = Number.NEGATIVE_INFINITY;
    });
  }

  /** True also when Redis cannot say: one look too many costs less than a repair that waits. */
  async lately(): Promise<boolean> {
    if (!this.isReady) return true;
    try {
      const answer = await withDeadline(
        this.redis.client.exists(KEY),
        ANSWER_WITHIN_MS,
      );
      return !answer.done || answer.value > 0;
    } catch {
      return true;
    }
  }

  private get isReady(): boolean {
    return this.redis.client.status === "ready";
  }
}
