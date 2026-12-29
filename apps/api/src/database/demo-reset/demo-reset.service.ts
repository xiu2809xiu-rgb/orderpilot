import { randomUUID } from "node:crypto";
import type { AuditEventRepository } from "../../audit/audit-event.repository.js";
import type { AuditService } from "../../audit/audit.service.js";
import type { AppConfig } from "../../config/app-config.js";
import type { RedisService } from "../../redis/redis.service.js";
import type { ObjectStorage } from "../../storage/object-storage.js";
import type { Database } from "../database.js";
import { refusalOfDatabase, refusalOfSettings } from "./demo-only.js";
import { DEMO_RESET_ACTION } from "./demo-reset-event.js";
import type { DemoResetRepository, Removed } from "./demo-reset.repository.js";

/** Emptying and seeding take seconds. Prisma would end them after five. */
const TRANSACTION_LIMIT_MS = 5 * 60_000;
/** A command to Redis waits for ever when nobody answers, so it gets a limit here. */
const REDIS_LIMIT_MS = 10_000;
/** So many files are deleted at a time. */
const FILES_AT_ONCE = 10;

export interface DemoResetResult {
  readonly removed: Removed;
  readonly filesDeleted: number;
  /** Files the store did not delete, after a second try. */
  readonly filesLeft: number;
  /** False when Redis did not answer: old jobs and counters are still in it. */
  readonly redisEmptied: boolean;
}

/** The demo is not what this would reset. The message says why, for the operator. */
export class DemoResetRefused extends Error {
  override readonly name = "DemoResetRefused";
}

/**
 * Puts the demo back to the sample data of a fresh start (#731, ADR 0126). The
 * site is stopped while it runs: `infra/deploy/reset-demo.sh` sees to that.
 */
export class DemoReset {
  constructor(
    private readonly config: AppConfig,
    private readonly tables: DemoResetRepository,
    private readonly events: AuditEventRepository,
    private readonly audit: AuditService,
    private readonly database: Database,
    private readonly redis: Pick<RedisService, "client">,
    private readonly storage: Pick<ObjectStorage, "delete">,
    /** Runs the seed, in the transaction that is open. */
    private readonly seed: () => Promise<void>,
  ) {}

  /** Why this must not be reset, or null. It changes nothing. */
  async refusal(): Promise<string | null> {
    return (
      refusalOfSettings(this.config) ??
      refusalOfDatabase({
        seeded: await this.events.existsByAction("system.seeded"),
        accountEmails: await this.tables.accountEmails(),
      })
    );
  }

  /**
   * One transaction empties the tables, seeds them and writes the event, so a
   * failure anywhere leaves the demo as it was. Only then do Redis and the
   * stored files go: nothing points at them any more.
   */
  async run(backup: string): Promise<DemoResetResult> {
    const { removed, files } = await this.database.transaction(
      () => this.startAgain(backup),
      { timeoutMs: TRANSACTION_LIMIT_MS },
    );
    const redisEmptied = await this.emptyRedis();
    const filesLeft = await this.deleteFiles(files);
    return {
      removed,
      filesDeleted: files.length - filesLeft,
      filesLeft,
      redisEmptied,
    };
  }

  private async startAgain(
    backup: string,
  ): Promise<{ removed: Removed; files: string[] }> {
    await this.tables.waitBriefly();
    // Asked here again: what is true in this transaction decides.
    const refusal = await this.refusal();
    if (refusal !== null) throw new DemoResetRefused(refusal);
    const files = await this.tables.fileKeys();
    const removed = await this.tables.counts();
    await this.tables.empty();
    await this.seed();
    await this.audit.record({
      actor: { kind: "system", name: "demo reset" },
      action: DEMO_RESET_ACTION,
      entityType: "System",
      entityId: "database",
      summary: "The demo went back to its sample data",
      // Where the state from before can be found, and how much it was.
      changes: { backup, ...removed },
      ip: null,
      traceId: `reset-${randomUUID()}`,
    });
    return { removed, files };
  }

  /** The number of this address only, never the whole server. */
  private async emptyRedis(): Promise<boolean> {
    let timer: NodeJS.Timeout | undefined;
    const limit = new Promise<false>((resolve) => {
      timer = setTimeout(resolve, REDIS_LIMIT_MS, false);
    });
    const emptied = this.redis.client.flushdb().then(
      () => true,
      () => false,
    );
    try {
      return await Promise.race([emptied, limit]);
    } finally {
      clearTimeout(timer);
    }
  }

  /** How many are left after a second try. */
  private async deleteFiles(keys: readonly string[]): Promise<number> {
    const once = await this.tryToDelete(keys);
    return once.length === 0 ? 0 : (await this.tryToDelete(once)).length;
  }

  /** The keys whose file could not be deleted. */
  private async tryToDelete(keys: readonly string[]): Promise<string[]> {
    const left: string[] = [];
    for (let at = 0; at < keys.length; at += FILES_AT_ONCE) {
      await Promise.all(
        keys.slice(at, at + FILES_AT_ONCE).map((key) =>
          this.storage.delete(key).catch(() => {
            left.push(key);
          }),
        ),
      );
    }
    return left;
  }
}
