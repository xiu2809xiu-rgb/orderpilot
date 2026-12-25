import { Inject, Injectable } from "@nestjs/common";
import type { ConnectorSource, ConnectorSummary } from "@orderpilot/shared";
import { AuditService } from "../../../audit/audit.service.js";
import type { AuthUser } from "../../../auth/auth-context.js";
import { Clock } from "../../../common/clock.js";
import { NotFoundError } from "../../../common/domain-error.js";
import { Database } from "../../../database/database.js";
import { MetricsService } from "../../../telemetry/metrics.service.js";
import { CONNECTOR_PROBE, type ConnectorProbe } from "../connector-probe.js";
import {
  SOURCE_OF_CONNECTOR,
  kindsOf,
  summaryOf,
} from "./connector-catalogue.js";
import {
  ConnectorStatusRepository,
  type CheckToStore,
  type ConnectorRecord,
} from "./connector-status.repository.js";

/** A check older than this is looked at again when the page is read. */
export const CHECK_MAX_AGE_MS = 30_000;

/** Said when the probe itself fails: a connector's own message never reaches a person. */
export const CHECK_COULD_NOT_RUN = "The check could not run";

export interface CheckRequest {
  readonly ip: string | null;
  readonly traceId: string;
}

type Outcome = Pick<CheckToStore, "status" | "detail">;

/**
 * Health recorded when someone looks at it, and mirrored in one row. There is
 * no timer and no queue job: the page reading the list refreshes a check older
 * than thirty seconds, and the Check button forces one (the connector still
 * answers from its own ten-second memory, so a button cannot hammer a token
 * endpoint). Only `health()` is called here, never a read: the status module
 * is given the narrow probe, not the connector.
 */
@Injectable()
export class ConnectorStatusService {
  private looking: Promise<Outcome> | null = null;

  constructor(
    @Inject(CONNECTOR_PROBE) private readonly probe: ConnectorProbe,
    @Inject(ConnectorStatusRepository)
    private readonly rows: ConnectorStatusRepository,
    @Inject(Database) private readonly database: Database,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(MetricsService) private readonly metrics: MetricsService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  /** The connector this process is built with, with the times of its row. */
  async list(): Promise<ConnectorSummary[]> {
    let row = await this.rows.findByKey(this.probe.id);
    const checkedAt = row?.lastCheckedAt?.getTime();
    const stale =
      checkedAt === undefined ||
      this.clock.now().getTime() - checkedAt > CHECK_MAX_AGE_MS;
    if (stale) row = await this.store(await this.look());
    return [this.summary(row)];
  }

  /**
   * A check a person asked for. It is audited as a decision of theirs; a
   * lazy refresh by a read is an observation and writes no event.
   */
  async check(
    key: string,
    user: AuthUser,
    info: CheckRequest,
  ): Promise<ConnectorSummary> {
    const actor = { kind: "user", userId: user.id, role: user.role } as const;
    if (key !== this.probe.id) {
      await this.audit.record({
        actor,
        action: "connector.check.refused",
        entityType: "Connector",
        entityId: key,
        summary: "A check of a connector that does not exist was refused",
        changes: { reason: "unknown-key" },
        ip: info.ip,
        traceId: info.traceId,
      });
      throw new NotFoundError("Connector");
    }
    // The probe is a network call: it runs before the transaction, never inside it.
    const outcome = await this.look();
    return this.database.transaction(async () => {
      const row = await this.store(outcome);
      await this.audit.record({
        actor,
        action: "connector.checked",
        entityType: "Connector",
        entityId: this.probe.id,
        summary: `Checked the ${this.probe.id} connection: ${outcome.status}`,
        changes: { status: outcome.status },
        ip: info.ip,
        traceId: info.traceId,
      });
      return this.summary(row);
    });
  }

  /** Callers that arrive while a look is running share it. */
  private look(): Promise<Outcome> {
    this.looking ??= this.probeOnce().finally(() => {
      this.looking = null;
    });
    return this.looking;
  }

  private async probeOnce(): Promise<Outcome> {
    try {
      const { status, detail } = await this.probe.health();
      return { status, detail };
    } catch {
      // Not the error's text: it could name an address.
      return { status: "down", detail: CHECK_COULD_NOT_RUN };
    }
  }

  private async store(outcome: Outcome): Promise<ConnectorRecord> {
    const now = this.clock.now();
    const row = await this.rows.upsertCheck(this.probe.id, {
      displayName: this.probe.label,
      source: this.source(),
      mock: this.probe.mock,
      status: outcome.status,
      detail: outcome.detail,
      checkedAt: now,
      // A refused sign-in or a timeout got nothing usable, so it moves nothing.
      answeredAt: outcome.status === "down" ? null : now,
    });
    this.metrics.setConnectorStatus(this.probe.id, outcome.status);
    return row;
  }

  private summary(row: ConnectorRecord | null): ConnectorSummary {
    const source = this.source();
    return summaryOf(
      this.probe,
      source,
      kindsOf(source, (kind) => this.probe.supports(kind)),
      row,
    );
  }

  private source(): ConnectorSource {
    const source = SOURCE_OF_CONNECTOR[this.probe.id];
    if (source === undefined) throw new Error("A connector has no source.");
    return source;
  }
}
