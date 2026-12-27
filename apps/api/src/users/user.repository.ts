import { Inject, Injectable } from "@nestjs/common";
import type { Role, UserListQuery, UserRef } from "@orderpilot/shared";
import { BaseRepository, type Page } from "../common/repository.js";
import { Database } from "../database/database.js";
import type { Prisma, User as UserRow } from "../generated/prisma/client.js";

/** A user as the services see it. The password hash stays inside the auth layer. */
export interface UserRecord {
  readonly id: string;
  readonly email: string;
  readonly displayName: string;
  readonly role: Role;
  readonly disabledAt: Date | null;
  readonly createdAt: Date;
  readonly passwordHash: string | null;
}

export interface NewUser {
  readonly email: string;
  readonly displayName: string;
  readonly role: Role;
  readonly passwordHash: string | null;
}

/** The only place the User table is read or written. Users are never deleted. */
@Injectable()
export class UserRepository extends BaseRepository<UserRecord, string> {
  protected readonly entityName = "User";

  constructor(@Inject(Database) private readonly database: Database) {
    super();
  }

  async findById(id: string): Promise<UserRecord | null> {
    const row = await this.database.client.user.findUnique({ where: { id } });
    return row ? toRecord(row) : null;
  }

  async findByEmail(email: string): Promise<UserRecord | null> {
    const row = await this.database.client.user.findUnique({
      where: { email: email.toLowerCase() },
    });
    return row ? toRecord(row) : null;
  }

  async list(query: UserListQuery): Promise<Page<UserRecord>> {
    const where: Prisma.UserWhereInput = {
      ...(query.active === undefined
        ? {}
        : { disabledAt: query.active === "true" ? null : { not: null } }),
      ...(query.role ? { role: query.role } : {}),
      ...(query.search
        ? {
            OR: [
              { displayName: { contains: query.search, mode: "insensitive" } },
              { email: { contains: query.search, mode: "insensitive" } },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.database.client.user.findMany({
        where,
        orderBy: [{ role: "asc" }, { email: "asc" }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.database.client.user.count({ where }),
    ]);
    return this.toPage(rows.map(toRecord), total, query);
  }

  /** Display names by id, for screens that show who did something. Unknown ids are left out. */
  async namesByIds(ids: readonly string[]): Promise<Map<string, string>> {
    if (ids.length === 0) return new Map();
    const rows = await this.database.client.user.findMany({
      where: { id: { in: [...ids] } },
      select: { id: true, displayName: true },
    });
    return new Map(rows.map((row) => [row.id, row.displayName]));
  }

  /**
   * The ids of the enabled accounts with these addresses, by address, in one
   * query that reads two columns. An unknown or disabled address is left out.
   */
  async idsByEmails(emails: readonly string[]): Promise<Map<string, string>> {
    if (emails.length === 0) return new Map();
    const rows = await this.database.client.user.findMany({
      where: {
        email: { in: emails.map((email) => email.toLowerCase()) },
        disabledAt: null,
      },
      select: { id: true, email: true },
    });
    return new Map(rows.map((row) => [row.email, row.id]));
  }

  /**
   * People by id as references: id, display name, email and role, and nothing
   * else. It selects those four columns only, because a UserRecord carries the
   * password hash and no hash may leave the auth layer for another module.
   * Unknown ids are left out.
   */
  async findRefsByIds(ids: readonly string[]): Promise<UserRef[]> {
    if (ids.length === 0) return [];
    return this.database.client.user.findMany({
      where: { id: { in: [...ids] } },
      select: { id: true, displayName: true, email: true, role: true },
    });
  }

  /** The role of each of these accounts, by id. A disabled account and an unknown id are left out. */
  async rolesOfOpenAccounts(
    ids: readonly string[],
  ): Promise<ReadonlyMap<string, Role>> {
    const rows = await this.database.client.user.findMany({
      where: { id: { in: [...new Set(ids)] }, disabledAt: null },
      select: { id: true, role: true },
    });
    return new Map(rows.map((row) => [row.id, row.role]));
  }

  async create(user: NewUser): Promise<UserRecord> {
    const row = await this.database.client.user.create({
      data: { ...user, email: user.email.toLowerCase() },
    });
    return toRecord(row);
  }

  async setPasswordHash(id: string, passwordHash: string): Promise<void> {
    await this.database.client.user.update({
      where: { id },
      data: { passwordHash },
    });
  }

  async setDisplayName(id: string, displayName: string): Promise<void> {
    await this.database.client.user.update({
      where: { id },
      data: { displayName },
    });
  }

  async setDisabledAt(
    id: string,
    disabledAt: Date | null,
  ): Promise<UserRecord> {
    const row = await this.database.client.user.update({
      where: { id },
      data: { disabledAt },
    });
    return toRecord(row);
  }
}

function toRecord(row: UserRow): UserRecord {
  return {
    id: row.id,
    email: row.email,
    displayName: row.displayName,
    role: row.role,
    disabledAt: row.disabledAt,
    createdAt: row.createdAt,
    passwordHash: row.passwordHash,
  };
}
