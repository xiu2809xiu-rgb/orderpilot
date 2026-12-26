import { AsyncLocalStorage } from "node:async_hooks";
import { Inject, Injectable, Logger } from "@nestjs/common";
import { errorNameOf } from "../common/error-name.js";
import type { Prisma } from "../generated/prisma/client.js";
import { PrismaService, type TableName } from "./prisma.service.js";

/** What a repository queries: the client, or the open transaction. */
export type DbClient = Prisma.TransactionClient;

/** Work that must not start before the commit, such as adding a job to a queue. */
export type AfterCommit = () => Promise<void>;

/** Told which tables a change wrote, once it is stored. */
export type WrittenListener = (tables: ReadonlySet<TableName>) => void;

interface OpenTransaction {
  readonly client: DbClient;
  /** Filled while the work runs, and run in this order once it has committed. */
  readonly afterCommit: AfterCommit[];
  /** The tables the work has changed so far. */
  readonly written: Set<TableName>;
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
  private readonly writtenListeners: WrittenListener[] = [];

  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {
    prisma.noteWrites((table) => {
      const open = this.open.getStore();
      if (open === undefined) this.tellWritten(new Set([table]));
      else open.written.add(table);
    });
  }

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
    const written = new Set<TableName>();
    const result = await this.prisma.client.$transaction(
      (client) => this.open.run({ client, afterCommit, written }, work),
      options?.timeoutMs === undefined ? {} : { timeout: options.timeoutMs },
    );
    if (written.size > 0) this.tellWritten(written);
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

  /**
   * Calls `listener` after every change that is stored, with the tables it
   * wrote: once for a transaction, and never for one that rolled back. It
   * covers every module, those that know nothing of the listener too.
   */
  onWritten(listener: WrittenListener): void {
    this.writtenListeners.push(listener);
  }

  /** Cheap round trip for the readiness check. */
  async ping(): Promise<void> {
    await this.prisma.client.$queryRaw`SELECT 1`;
  }

  /** The change is stored by now, so a listener that throws must not make it look like a failure. */
  private tellWritten(tables: ReadonlySet<TableName>): void {
    for (const listener of this.writtenListeners) {
      try {
        listener(tables);
      } catch (error) {
        this.logger.error(
          { errorName: errorNameOf(error) },
          "A listener for written tables failed; the change itself is stored",
        );
      }
    }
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
