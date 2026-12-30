import { Prisma } from "../../generated/prisma/client.js";
import type { Database } from "../database.js";

/** How much of what visitors left behind a reset takes away. */
export interface Removed {
  readonly orders: number;
  readonly documents: number;
  readonly auditEvents: number;
}

/**
 * Not emptied. It is what the daily ceiling on real AI providers counts from
 * (ADR 0089), and a visitor could otherwise spend a day's money twice. It holds
 * numbers and no text, and no other table points at it or is pointed at by it.
 */
const USAGE_TABLE = Prisma.ModelName.AiUsageRecord;

/** Every other table of the app. Prisma's own list of migrations is none of its models. */
export const EMPTIED_TABLES = Object.values(Prisma.ModelName).filter(
  (name) => name !== USAGE_TABLE,
);

/**
 * The SQL that empties the demo. It is made by hand in the script and is not in
 * any module, so nothing the web app can reach holds it.
 */
export class DemoResetRepository {
  constructor(private readonly database: Database) {}

  /** A statement gives up after ten seconds instead of waiting behind somebody else's. */
  async waitBriefly(): Promise<void> {
    await this.database.client.$executeRaw`SET LOCAL lock_timeout = '10s'`;
  }

  async accountEmails(): Promise<string[]> {
    const users = await this.database.client.user.findMany({
      select: { email: true },
    });
    return users.map((user) => user.email);
  }

  /** The keys of the stored files, which the tables forget when they are emptied. */
  async fileKeys(): Promise<string[]> {
    const { client } = this.database;
    const documents = await client.document.findMany({
      select: { objectKey: true },
    });
    const pictures = await client.profilePicture.findMany({
      where: { objectDeletedAt: null },
      select: { objectKey: true },
    });
    return [...documents, ...pictures].map((row) => row.objectKey);
  }

  async counts(): Promise<Removed> {
    const { client } = this.database;
    return {
      orders: await client.salesOrder.count(),
      documents: await client.document.count(),
      auditEvents: await client.auditEvent.count(),
    };
  }

  /**
   * Empties the tables. The audit table refuses that on purpose, so its trigger
   * is off for this one statement. It takes the owner of the table, and the
   * transaction that holds all of it puts the trigger back in any case.
   *
   * With no CASCADE: a table that is not in the list and points at one that is
   * makes the statement fail, and is never emptied unasked.
   */
  async empty(): Promise<void> {
    const { client } = this.database;
    const tables = Prisma.raw(
      EMPTIED_TABLES.map((name) => `"${name}"`).join(", "),
    );
    await client.$executeRaw`ALTER TABLE "AuditEvent" DISABLE TRIGGER USER`;
    await client.$executeRaw`TRUNCATE TABLE ${tables} RESTART IDENTITY`;
    await client.$executeRaw`ALTER TABLE "AuditEvent" ENABLE TRIGGER USER`;
    // The mock costs nothing and is not counted, so its calls go with the rest.
    await client.aiUsageRecord.deleteMany({ where: { provider: "mock" } });
  }
}
