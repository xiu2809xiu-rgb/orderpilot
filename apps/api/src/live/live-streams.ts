import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import type { Response } from "express";
import type { AuthContext } from "../auth/auth-context.js";
import { Clock } from "../common/clock.js";
import {
  DomainError,
  UpstreamUnavailableError,
} from "../common/domain-error.js";
import { errorNameOf } from "../common/error-name.js";
import type { TableName } from "../database/prisma.service.js";
import { MetricsService } from "../telemetry/metrics.service.js";
import { LiveAccess } from "./live-access.js";
import { LiveChannel } from "./live-channel.js";
import { LiveStream } from "./live-stream.js";
import { listsOf, mayChangeRights, mayEndSignIns } from "./live-tables.js";

/** More than one browser has windows in sight, so a script that opens streams only ends its own. */
export const MOST_PER_SESSION = 8;

/** What one process holds open. A page that is refused asks every 30 seconds instead, as it always has. */
export const MOST_STREAMS = 500;

/**
 * Nor can one account take all of those, by signing in many times. It is no
 * small number, because the demo accounts are shared by everyone who looks at
 * the demo.
 */
export const MOST_PER_ACCOUNT = 50;

export const STREAM_HEADERS = {
  "Content-Type": "text/event-stream; charset=utf-8",
  // no-transform: a proxy that compressed the answer would hold its messages back.
  "Cache-Control": "no-store, no-transform",
  // nginx collects an answer before it passes it on, unless told not to.
  "X-Accel-Buffering": "no",
};

/**
 * The open pages of this process. Each is told which lists have changed, and
 * its stream ends as soon as the person signs out, the account is closed or
 * the rights of any role change: the page then comes back through the guards.
 *
 * A stream that is open is one that hears of every change. When Redis goes
 * away they all end, and none opens until it is back.
 */
@Injectable()
export class LiveStreams implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(LiveStreams.name);
  /** Oldest first. */
  private readonly streams = new Set<LiveStream>();
  private closing = false;
  /** How often a look at the sign-ins has been asked for. */
  private looksAsked = 0;
  private looking = false;

  constructor(
    @Inject(LiveChannel) private readonly channel: LiveChannel,
    @Inject(LiveAccess) private readonly access: LiveAccess,
    @Inject(MetricsService) private readonly metrics: MetricsService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  onModuleInit(): void {
    this.channel.onChange({
      written: (tables) => {
        this.written(tables);
      },
      lost: () => {
        this.endAll();
      },
    });
  }

  /** Before the server closes: it waits for every answer that is still open. */
  onModuleDestroy(): void {
    this.closing = true;
    this.endAll();
  }

  /** Answers a page's request and keeps the answer open. It throws before it has written anything. */
  async open(auth: AuthContext, res: Response): Promise<void> {
    // It left while the guards were at work, and nothing would tell of that again.
    if (res.destroyed) return;
    if (this.closing) throw unavailable();
    this.makeRoomFor(auth.sessionId);
    if (this.isFullFor(auth.user.id)) throw unavailable();
    const stream = this.add(auth, res);
    try {
      // It is on the list by now, and hears. So a sign-out or a change of
      // rights that the questions below are too early to see ends it.
      if (!(await this.channel.hearsOthers())) throw unavailable();
      const [lists, signedIn] = await Promise.all([
        this.access.listsFor(auth.user),
        this.access.stillSignedIn([auth]),
      ]);
      if (!signedIn.has(auth)) {
        throw new DomainError(
          "SESSION_EXPIRED",
          "Your session has ended. Sign in again.",
        );
      }
      res.status(200).set(STREAM_HEADERS);
      res.flushHeaders();
      stream.start(lists, this.clock.now());
    } catch (error) {
      stream.end();
      throw error;
    }
  }

  private add(auth: AuthContext, res: Response): LiveStream {
    const stream = new LiveStream(auth, res, () => {
      this.streams.delete(stream);
      this.metrics.setLiveStreams(this.streams.size);
    });
    this.streams.add(stream);
    this.metrics.setLiveStreams(this.streams.size);
    // The page has gone, or the network has.
    res.once("close", () => {
      stream.end();
    });
    return stream;
  }

  private makeRoomFor(sessionId: string): void {
    const own = [...this.streams].filter(
      (stream) => stream.auth.sessionId === sessionId,
    );
    if (own.length >= MOST_PER_SESSION) own[0]?.end();
  }

  private isFullFor(userId: string): boolean {
    if (this.streams.size >= MOST_STREAMS) return true;
    const own = [...this.streams].filter(({ auth }) => auth.user.id === userId);
    return own.length >= MOST_PER_ACCOUNT;
  }

  private written(tables: ReadonlySet<TableName>): void {
    if (mayChangeRights(tables)) {
      // Each page asks again which lists it may be told about, and asks for its lists as it does.
      this.endAll();
      return;
    }
    const lists = listsOf(tables);
    for (const stream of this.streams) stream.tell(lists);
    if (mayEndSignIns(tables)) void this.endSignedOut();
  }

  /**
   * One look at a time, however many people sign in at once. A change during a
   * look is seen by the next one.
   */
  private async endSignedOut(): Promise<void> {
    this.looksAsked += 1;
    if (this.looking) return;
    this.looking = true;
    try {
      let answered: number;
      do {
        answered = this.looksAsked;
        const open = [...this.streams];
        if (open.length === 0) return;
        const signedIn = await this.access.stillSignedIn(
          open.map(({ auth }) => auth),
        );
        for (const stream of open) {
          if (!signedIn.has(stream.auth)) stream.end();
        }
      } while (answered !== this.looksAsked);
    } catch (error) {
      // Not known who is still signed in, so nobody is taken to be.
      this.logger.warn(
        { errorName: errorNameOf(error) },
        "The sign-ins of the open pages could not be read; their streams are ended",
      );
      this.endAll();
    } finally {
      this.looking = false;
    }
  }

  private endAll(): void {
    for (const stream of [...this.streams]) stream.end();
  }
}

function unavailable(): UpstreamUnavailableError {
  return new UpstreamUnavailableError(
    "Live updates are not available right now. The page asks for its lists again by itself.",
  );
}
