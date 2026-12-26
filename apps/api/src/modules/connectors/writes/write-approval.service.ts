import { Inject, Injectable } from "@nestjs/common";
import { AuditService } from "../../../audit/audit.service.js";
import { Clock } from "../../../common/clock.js";
import { ValidationFailedError } from "../../../common/domain-error.js";
import { toFieldIssues } from "../../../common/zod-validation.pipe.js";
import { Database } from "../../../database/database.js";
import { SYSTEM_CONNECTOR } from "../system-connector.token.js";
import type { SystemConnector } from "../domain/system-connector.js";
import { selfApproval } from "./domain/write-approval-rules.js";
import {
  writeCommandSchema,
  type WriteCommand,
} from "./domain/write-command.js";
import {
  previewHashOf,
  renderPreview,
  type WritePreview,
} from "./domain/write-preview.js";
import {
  CONNECTOR_WRITE_SETTINGS,
  type ConnectorWriteSettings,
} from "./connector-write-settings.js";
import { WriteApprovalRepository } from "./write-approval.repository.js";
import { WriteRefusals } from "./write-refusals.js";
import {
  WRITE_ENTITY,
  type Authorise,
  type WriteActor,
  type WriteRequestInfo,
} from "./write-types.js";

export interface Proposal {
  readonly id: string;
  readonly preview: WritePreview;
  readonly previewHash: string;
  readonly expiresAt: Date;
}

const actorOf = (actor: WriteActor) =>
  ({ kind: "user", userId: actor.id, role: actor.role }) as const;

/**
 * The two people a write needs: one proposes a command and sees its preview,
 * a second approves exactly that command. A person may never approve what they
 * proposed, compared by user id and never by role. Each step first runs the
 * consumer's `authorise`, which asks area 4's policy whether this person may
 * take it. This service has no route: each story that writes brings its own.
 */
@Injectable()
export class WriteApprovalService {
  constructor(
    @Inject(SYSTEM_CONNECTOR) private readonly connector: SystemConnector,
    @Inject(WriteApprovalRepository)
    private readonly approvals: WriteApprovalRepository,
    @Inject(WriteRefusals) private readonly refusals: WriteRefusals,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(Database) private readonly database: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(CONNECTOR_WRITE_SETTINGS)
    private readonly settings: ConnectorWriteSettings,
  ) {}

  async propose(
    command: WriteCommand,
    proposer: WriteActor,
    info: WriteRequestInfo,
    authorise: Authorise,
  ): Promise<Proposal> {
    const previewHash = previewHashOf(this.connector.id, command);
    await this.refusals.authorised(authorise, previewHash, proposer, info, {
      previewHash,
      step: "propose",
    });
    if (!this.connector.writable) {
      return this.refusals.refuse(
        "write-unsupported",
        previewHash,
        proposer,
        info,
        {
          previewHash,
          step: "propose",
        },
      );
    }
    // A TypeScript type lets an extra key through, so the strict schema decides
    // what is stored: a bank field is refused here and never reaches the table.
    const parsed = writeCommandSchema.safeParse(command);
    if (!parsed.success) {
      throw new ValidationFailedError(toFieldIssues(parsed.error));
    }
    const now = this.clock.now();
    const expiresAt = new Date(
      now.getTime() + this.settings.approvalMinutes * 60_000,
    );
    return this.database.transaction(async () => {
      const row = await this.approvals.insert({
        connectorKey: this.connector.id,
        operation: command.operation,
        previewHash,
        command: parsed.data,
        requestedByUserId: proposer.id,
        expiresAt,
        traceId: info.traceId,
      });
      await this.event("proposed", row.id, proposer, info, {
        operation: command.operation,
        previewHash,
        connectorId: this.connector.id,
        expiresAt: expiresAt.toISOString(),
      });
      return {
        id: row.id,
        preview: renderPreview(this.connector, parsed.data),
        previewHash,
        expiresAt,
      };
    });
  }

  async approve(
    id: string,
    approver: WriteActor,
    info: WriteRequestInfo,
    authorise: Authorise,
  ): Promise<void> {
    await this.decide("approved", id, approver, info, authorise);
  }

  async reject(
    id: string,
    approver: WriteActor,
    info: WriteRequestInfo,
    authorise: Authorise,
  ): Promise<void> {
    await this.decide("rejected", id, approver, info, authorise);
  }

  private async decide(
    decision: "approved" | "rejected",
    id: string,
    person: WriteActor,
    info: WriteRequestInfo,
    authorise: Authorise,
  ): Promise<void> {
    const step = decision === "approved" ? "approve" : "reject";
    // Before the row is read, so a person who may not act learns nothing about it.
    await this.refusals.authorised(authorise, id, person, info, { step });
    const row = await this.approvals.findById(id);
    if (row === null) {
      return this.refusals.refuse("unknown-approval", id, person, info, {
        step,
      });
    }
    const extra = { previewHash: row.previewHash, step };
    if (row.connectorKey !== this.connector.id) {
      return this.refusals.refuse("wrong-connector", id, person, info, extra);
    }
    if (
      decision === "approved" &&
      selfApproval(row.requestedByUserId, person.id)
    ) {
      return this.refusals.refuse("self-approval", id, person, info, extra);
    }
    const now = this.clock.now();
    const decided = await this.database.transaction(async () => {
      if (!(await this.approvals.decide(id, decision, person.id, now))) {
        return false;
      }
      await this.event(
        decision === "approved" ? "approved" : "rejected",
        id,
        person,
        info,
        {
          operation: row.operation,
          previewHash: row.previewHash,
          connectorId: row.connectorKey,
        },
      );
      return true;
    });
    if (!decided) {
      const reason =
        row.expiresAt.getTime() <= now.getTime()
          ? "expired"
          : "already-decided";
      await this.refusals.refuse(reason, id, person, info, extra);
    }
  }

  private event(
    verb: string,
    id: string,
    actor: WriteActor,
    info: WriteRequestInfo,
    changes: Record<string, unknown>,
  ): Promise<unknown> {
    return this.audit.record({
      actor: actorOf(actor),
      action: `connector.write.${verb}`,
      entityType: WRITE_ENTITY,
      entityId: id,
      summary: `A connector write was ${verb}`,
      changes,
      ip: info.ip,
      traceId: info.traceId,
    });
  }
}
