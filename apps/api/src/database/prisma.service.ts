import { Inject, Injectable, type OnModuleDestroy } from "@nestjs/common";
import { PrismaPg } from "@prisma/adapter-pg";
import { AppConfig } from "../config/app-config.js";
import type { Prisma } from "../generated/prisma/client.js";
import { PrismaClient } from "../generated/prisma/client.js";
import { changesRows } from "./changes-rows.js";

/** One of our tables, by the name of its Prisma model. */
export type TableName = Prisma.ModelName;

/**
 * Owns the one Prisma client of the process, connected through the pg driver
 * adapter. Only `Database` and the repositories use it: nothing else imports
 * Prisma (a lint rule checks).
 */
@Injectable()
export class PrismaService implements OnModuleDestroy {
  readonly client: PrismaClient;
  private noteWrite: (table: TableName) => void = () => undefined;

  constructor(@Inject(AppConfig) config: AppConfig) {
    const client = new PrismaClient({
      adapter: new PrismaPg({ connectionString: config.database.url }),
    });
    // It adds no method and changes no query and no answer, so the client keeps its type.
    this.client = client.$extends({
      name: "written-tables",
      query: {
        $allModels: {
          $allOperations: async ({ model, operation, args, query }) => {
            const answer: unknown = await query(args);
            if (changesRows(operation, answer)) this.noteWrite(model);
            return answer;
          },
        },
      },
    }) as unknown as PrismaClient;
  }

  /**
   * Calls `note` for every table a query changed, as soon as the query has
   * answered. `Database` is the one that asks: it knows whether a transaction
   * is still open, and tells everybody else once that has committed.
   *
   * SQL written by hand passes unseen. A repository that changes rows with
   * `$executeRaw` has to change the same record through the client too, or the
   * open pages are not told.
   */
  noteWrites(note: (table: TableName) => void): void {
    this.noteWrite = note;
  }

  async onModuleDestroy(): Promise<void> {
    await this.client.$disconnect();
  }
}
