import { Inject, Injectable } from "@nestjs/common";
import { AuditService } from "../../../audit/audit.service.js";
import { Clock } from "../../../common/clock.js";
import { Database } from "../../../database/database.js";
import {
  WriteFailure,
  isWritable,
  type WritableConnector,
  type WriteResult,
} from "../domain/writable-connector.js";
import type { SystemConnector } from "../domain/system-connector.js";
import { SYSTEM_CONNECTOR } from "../system-connector.token.js";
import type { ApprovedWrite } from "./domain/approved-write.js";
import type { WriteCommand } from "./domain/write-command.js";
import { previewHashOf } from "./domain/write-preview.js";
import { ApprovalGate } from "./approval-gate.js";
import { WriteApprovalRepository } from "./write-approval.repository.js";
import { WriteRefusals } from "./write-refusals.js";
import {
  WRITE_ENTITY,
  type Authorise,
  type WriteActor,
  type WriteReport,
  type WriteRequestInfo,
} from "./write-types.js";

const actorOf = (actor: WriteActor) =>
  ({ kind: "user", userId: actor.id, role: actor.role }) as const;

function referenceText(reference: WriteResult["reference"]): string | null {
  return reference === null ? null : reference.number;
}

/**
 * Makes the write an approval allows, once. Two transactions and never one
 * around the network call: the first spends the approval and writes the
 * `attempted` event, then the call, then the second stores the outcome. If the
 * process dies in between, the approval stays spent with no outcome and the
 * audit shows an attempt, so a person looks in the other system. Nothing is
 * retried automatically.
 */
@Injectable()
export class ConnectorWriteService {
  constructor(
    @Inject(SYSTEM_CONNECTOR) private readonly connector: SystemConnector,
    @Inject(ApprovalGate) private readonly gate: ApprovalGate,
    @Inject(WriteApprovalRepository)
    private readonly approvals: WriteApprovalRepository,
    @Inject(WriteRefusals) private readonly refusals: WriteRefusals,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(Database) private readonly database: Database,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async execute(
    approvalId: string,
    command: WriteCommand,
    actor: WriteActor,
    info: WriteRequestInfo,
    authorise: Authorise,
  ): Promise<WriteReport> {
    // A caller's transaction would take both of ours in, so the attempt would not be
    // committed before the call and a rollback would free a spent approval.
    if (this.database.inTransaction) {
      throw new Error("A connector write cannot run inside a transaction.");
    }
    const previewHash = previewHashOf(this.connector.id, command);
    const refused = { previewHash, step: "execute" };
    await this.refusals.authorised(authorise, approvalId, actor, info, refused);
    const { connector } = this;
    if (!isWritable(connector)) {
      return this.refusals.refuse(
        "write-unsupported",
        approvalId,
        actor,
        info,
        refused,
      );
    }
    const claim = await this.database.transaction(async () => {
      const claimed = await this.gate.claim(
        approvalId,
        connector.id,
        command,
        this.clock.now(),
      );
      if (claimed.kind === "granted") {
        await this.event("attempted", approvalId, actor, info, {
          operation: command.operation,
          previewHash,
          connectorId: connector.id,
        });
      }
      return claimed;
    });
    if (claim.kind === "refused") {
      return this.refusals.refuse(
        claim.reason,
        approvalId,
        actor,
        info,
        refused,
      );
    }
    const report = await this.send(connector, claim.grant);
    await this.database.transaction(async () => {
      await this.approvals.recordOutcome(
        approvalId,
        report.outcome,
        "reference" in report ? report.reference : null,
      );
      await this.event(report.outcome, approvalId, actor, info, {
        operation: command.operation,
        previewHash,
        connectorId: connector.id,
        outcome: report.outcome,

        ...("reference" in report && report.reference !== null
          ? { reference: report.reference }
          : {}),
        ...("steps" in report ? { steps: report.steps } : {}),
        ...("code" in report && report.code !== null
          ? { code: report.code }
          : {}),
      });
    });
    return report;
  }

  private async send(
    connector: WritableConnector,
    grant: ApprovedWrite,
  ): Promise<WriteReport> {
    try {
      const result = await connector.write(grant);
      return {
        outcome: "done",
        reference: referenceText(result.reference),
        steps: result.steps,
      };
    } catch (error) {
      if (error instanceof WriteFailure) return reportOf(error);
      // Anything else after the claim may have reached the system: say so, and do not guess.
      return { outcome: "unknown", reference: null };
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
      summary: `A connector write ${verb}`,
      changes,
      ip: info.ip,
      traceId: info.traceId,
    });
  }
}

function reportOf(failure: WriteFailure): WriteReport {
  const reference = referenceText(failure.reference);
  switch (failure.outcome) {
    case "rejected":
      return { outcome: "rejected", code: failure.code };
    case "partial":
      return {
        outcome: "partial",
        reference,
        steps: failure.steps,
        code: failure.code,
      };
    case "unknown":
      return { outcome: "unknown", reference };
    case "not-sent":
      return { outcome: "not-sent" };
  }
}
