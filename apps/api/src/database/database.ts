import { AsyncLocalStorage } from "node:async_hooks";
import { Inject, Injectable, Logger } from "@nestjs/common";
import { errorNameOf } from "../common/error-name.js";
import type { Prisma } from "../generated/prisma/client.js";
import { PrismaService } from "./prisma.service.js";

/** What a repository queries: the client, or the open transaction. */
export type DbClient = Prisma.TransactionClient;

/** Work that must not start before the commit, such as adding a job to a queue. */
export type AfterCommit = () => Promise<void>;

interface OpenTransaction {
  readonly client: DbClient;
  /** Filled while the work runs, and run in this order once it has committed. */
  readonly afterCommit: AfterCommit[];
}

/**
 * Hands repositories the right client and lets a service run work in one
 * transaction.
 *
 * A service wraps a business change in `transaction(...)`. Every repository
 * call inside it, however deep, then uses that transaction through `client`,
 * with no client passed around. The audit writer joins the same transaction,
 * so a rollback leaves no audit event for work that never happened. A call
 * outside any transaction uses the plain client.
 */
@Injectable()
export class Database {
  private readonly logger = new Logger(Database.name);
  private readonly open = new AsyncLocalStorage<OpenTransaction>();

  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /** The open transaction if there is one, else the shared client. */
  get client(): DbClient {
    return this.open.getStore()?.client ?? this.prisma.client;
  }

  get inTransaction(): boolean {
    return this.open.getStore() !== undefined;
  }

  /**
   * Runs `work` in a transaction and commits when it resolves. Any throw rolls
   * everything back. Inside a transaction already, `work` simply joins it, and
   * the options of that call are ignored: the outer transaction keeps its own.
   *
   * It resolves once the work asked for with `afterCommit` has run too.
   *
   * Prisma closes an interactive transaction after 5 seconds. Work that waits
   * on something slower, such as a mail server, passes `timeoutMs`.
   */
  async transaction<T>(
    work: () => Promise<T>,
    options?: { readonly timeoutMs?: number },
  ): Promise<T> {
    if (this.inTransaction) return work();
    const afterCommit: AfterCommit[] = [];
    const result = await this.prisma.client.$transaction(
      (client) => this.open.run({ client, afterCommit }, work),
      options?.timeoutMs === undefined ? {} : { timeout: options.timeoutMs },
    );
    for (const next of afterCommit) await this.runAfterCommit(next);
    return result;
  }

  /**
   * Runs `work` once the open transaction has committed, and never when it
   * rolls back. Outside a transaction it runs at once. The change is stored by
   * then, so a failure is logged and never thrown: whatever `work` does needs
   * something else that finds what it missed, such as a sweep.
   */
  async afterCommit(work: AfterCommit): Promise<void> {
    const open = this.open.getStore();
    if (open === undefined) {
      await this.runAfterCommit(work);
      return;
    }
    open.afterCommit.push(work);
  }

  /** Cheap round trip for the readiness check. */
  async ping(): Promise<void> {
    await this.prisma.client.$queryRaw`SELECT 1`;
  }

  private async runAfterCommit(work: AfterCommit): Promise<void> {
    try {
      await work();
    } catch (error) {
      this.logger.error(
        { errorName: errorNameOf(error) },
        "Work after a commit failed; the change itself is stored",
      );
    }
  }
}
