import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import type { Redis } from "ioredis";
import { withDeadline } from "../common/deadline.js";
import { errorNameOf } from "../common/error-name.js";
import { Database } from "../database/database.js";
import type { TableName } from "../database/prisma.service.js";
import { RedisService } from "../redis/redis.service.js";
import { concernsPages, isTableName } from "./live-tables.js";

/** How long a page that opens waits for this process to hear the others. */
export const HEAR_WITHIN_MS = 2_000;

export interface LiveListener {
  /** A change to these tables is stored, by this process or by another one. */
  readonly written: (tables: ReadonlySet<TableName>) => void;
  /** This process no longer hears the others: whatever comes next may be missed. */
  readonly lost: () => void;
}

/**
 * Carries "these tables have changed" from the process that stored a change to
 * every process with open pages, itself among them, through Redis. A message
 * holds table names and nothing else.
 *
 * It takes them from `Database`, after the commit, so no module has to know
 * that pages are listening. Redis keeps no message: what is sent while nobody
 * listens is gone, and a page that opens asks for everything itself.
 */
@Injectable()
export class LiveChannel implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(LiveChannel.name);
  /** Every database number of a Redis server shares its channels, so the number is in the name. */
  private readonly name: string;
  /** What still has to be sent. Names only, so it stays small however long Redis is away. */
  private readonly unsent = new Set<TableName>();
  private readonly listeners: LiveListener[] = [];
  /** A connection that listens can do nothing else, so it is a second one, opened for the first page. */
  private subscriber: Redis | undefined;
  /** Settled while this process hears the others. */
  private hearing = Promise.withResolvers<true>();
  private hears = false;

  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(RedisService) private readonly redis: RedisService,
  ) {
    this.name = `orderpilot:live:${String(redis.client.options.db ?? 0)}`;
  }

  onModuleInit(): void {
    this.database.onWritten((tables) => {
      for (const table of tables) {
        if (concernsPages(table)) this.unsent.add(table);
      }
      this.send();
    });
    this.redis.client.on("ready", () => {
      this.send();
    });
  }

  onModuleDestroy(): void {
    this.subscriber?.disconnect();
  }

  onChange(listener: LiveListener): void {
    this.listeners.push(listener);
  }

  /**
   * Whether this process hears the others. It waits a moment for a connection
   * that is still being made, and answers false when Redis is away.
   */
  async hearsOthers(): Promise<boolean> {
    this.subscriber ??= this.connect();
    const { done } = await withDeadline(this.hearing.promise, HEAR_WITHIN_MS);
    return done;
  }

  private send(): void {
    // A command given while Redis is away would wait in memory, one for every change.
    if (this.unsent.size === 0 || this.redis.client.status !== "ready") return;
    const message = [...this.unsent].join(",");
    this.unsent.clear();
    this.redis.client.publish(this.name, message).catch((error: unknown) => {
      this.logger.warn(
        { errorName: errorNameOf(error) },
        "The open pages could not be told of a change; they show it at their next look",
      );
    });
  }

  private connect(): Redis {
    const subscriber = this.redis.client.duplicate({
      // Subscribed again below, where it is known when that has happened.
      autoResubscribe: false,
    });
    // The readiness check reports a Redis that is away.
    subscriber.on("error", () => undefined);
    subscriber.on("message", (_channel, message) => {
      const tables = new Set(message.split(",").filter(isTableName));
      for (const listener of this.listeners) listener.written(tables);
    });
    subscriber.on("ready", () => {
      subscriber.subscribe(this.name).then(
        () => {
          this.hears = true;
          this.hearing.resolve(true);
        },
        // The connection went before the answer: the next one asks again.
        () => undefined,
      );
    });
    subscriber.on("close", () => {
      if (!this.hears) return;
      this.hears = false;
      this.hearing = Promise.withResolvers();
      for (const listener of this.listeners) listener.lost();
    });
    return subscriber;
  }
}
