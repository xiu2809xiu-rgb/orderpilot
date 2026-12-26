import { Inject, Injectable } from "@nestjs/common";
import type { PageQuery } from "@orderpilot/shared";
import { BaseRepository, type Page } from "../../../common/repository.js";
import { Database } from "../../../database/database.js";

/** A row as the service reads it: no id of a record in another system, ever. */
export interface ConnectorRecord {
  readonly id: string;
  readonly key: string;
  readonly displayName: string;
  readonly source: string;
  readonly mock: boolean;
  readonly lastStatus: string | null;
  readonly lastDetail: string | null;
  readonly lastCheckedAt: Date | null;
  readonly lastAnsweredAt: Date | null;
}

export interface CheckToStore {
  readonly displayName: string;
  readonly source: string;
  readonly mock: boolean;
  readonly status: "up" | "degraded" | "down";
  readonly detail: string;
  readonly checkedAt: Date;
  /** Set only for a check that got a usable answer; otherwise the stored time stays. */
  readonly answeredAt: Date | null;
}

const SELECT = {
  id: true,
  key: true,
  displayName: true,
  source: true,
  mock: true,
  lastStatus: true,
  lastDetail: true,
  lastCheckedAt: true,
  lastAnsweredAt: true,
} as const;

/** The only place Prisma is called for the connector row. */
@Injectable()
export class ConnectorStatusRepository extends BaseRepository<
  ConnectorRecord,
  string
> {
  protected readonly entityName = "Connector";

  constructor(@Inject(Database) private readonly database: Database) {
    super();
  }

  findById(id: string): Promise<ConnectorRecord | null> {
    return this.database.client.connector.findUnique({
      where: { id },
      select: SELECT,
    });
  }

  findByKey(key: string): Promise<ConnectorRecord | null> {
    return this.database.client.connector.findUnique({
      where: { key },
      select: SELECT,
    });
  }

  async list(query: PageQuery): Promise<Page<ConnectorRecord>> {
    const [items, total] = await Promise.all([
      this.database.client.connector.findMany({
        select: SELECT,
        orderBy: { key: "asc" },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.database.client.connector.count(),
    ]);
    return this.toPage(items, total, query);
  }

  /** The row of a connector, made on its first check and mirrored on every one after. */
  upsertCheck(key: string, check: CheckToStore): Promise<ConnectorRecord> {
    const shared = {
      displayName: check.displayName,
      source: check.source,
      mock: check.mock,
      lastStatus: check.status,
      lastDetail: check.detail,
      lastCheckedAt: check.checkedAt,
    };
    return this.database.client.connector.upsert({
      where: { key },
      create: { key, ...shared, lastAnsweredAt: check.answeredAt },
      // undefined leaves the stored time alone: a failed check never moves it.
      update: { ...shared, lastAnsweredAt: check.answeredAt ?? undefined },
      select: SELECT,
    });
  }
}
