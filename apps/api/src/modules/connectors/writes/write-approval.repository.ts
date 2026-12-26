import { Inject, Injectable } from "@nestjs/common";
import { Database } from "../../../database/database.js";
import type { Decision } from "./domain/write-approval-rules.js";
import type { WriteCommand } from "./domain/write-command.js";
import { writeCommandSchema } from "./domain/write-command.js";

/** A stored approval as the services read it. */
export interface WriteApprovalRecord {
  readonly id: string;
  readonly connectorKey: string;
  readonly operation: string;
  readonly previewHash: string;
  readonly command: WriteCommand;
  readonly requestedByUserId: string;
  readonly requestedAt: Date;
  readonly expiresAt: Date;
  readonly decision: Decision;
  readonly decidedByUserId: string | null;
  readonly decidedAt: Date | null;
  readonly consumedAt: Date | null;
  readonly outcome: string | null;
  readonly reference: string | null;
}

export interface NewApproval {
  readonly connectorKey: string;
  readonly operation: string;
  readonly previewHash: string;
  readonly command: WriteCommand;
  readonly requestedByUserId: string;
  readonly expiresAt: Date;
  readonly traceId: string;
}

const DECISIONS: readonly Decision[] = ["pending", "approved", "rejected"];

/** The only place Prisma is called for connector write approvals. */
@Injectable()
export class WriteApprovalRepository {
  constructor(@Inject(Database) private readonly database: Database) {}

  async insert(input: NewApproval): Promise<WriteApprovalRecord> {
    const row = await this.database.client.connectorWriteApproval.create({
      data: {
        connectorKey: input.connectorKey,
        operation: input.operation,
        previewHash: input.previewHash,
        command: input.command,
        requestedByUserId: input.requestedByUserId,
        expiresAt: input.expiresAt,
        traceId: input.traceId,
      },
    });
    return toRecord(row);
  }

  async findById(id: string): Promise<WriteApprovalRecord | null> {
    const row = await this.database.client.connectorWriteApproval.findUnique({
      where: { id },
    });
    return row === null ? null : toRecord(row);
  }

  /** Approves or rejects a pending approval that has not run out. False when it was not pending, or has expired. */
  async decide(
    id: string,
    decision: "approved" | "rejected",
    userId: string,
    now: Date,
  ): Promise<boolean> {
    const { count } =
      await this.database.client.connectorWriteApproval.updateMany({
        where: { id, decision: "pending", expiresAt: { gt: now } },
        data: { decision, decidedByUserId: userId, decidedAt: now },
      });
    return count === 1;
  }

  /**
   * The one-time claim: a single conditional update, so two callers racing for
   * one approval cannot both win. Every condition is in the `where`; a row
   * changed means the caller holds the grant.
   */
  async claim(
    id: string,
    connectorKey: string,
    previewHash: string,
    now: Date,
  ): Promise<boolean> {
    const { count } =
      await this.database.client.connectorWriteApproval.updateMany({
        where: {
          id,
          connectorKey,
          previewHash,
          decision: "approved",
          consumedAt: null,
          expiresAt: { gt: now },
        },
        data: { consumedAt: now },
      });
    return count === 1;
  }

  async recordOutcome(
    id: string,
    outcome: string,
    reference: string | null,
  ): Promise<void> {
    await this.database.client.connectorWriteApproval.update({
      where: { id },
      data: { outcome, reference },
    });
  }
}

function toRecord(row: {
  id: string;
  connectorKey: string;
  operation: string;
  previewHash: string;
  command: unknown;
  requestedByUserId: string;
  requestedAt: Date;
  expiresAt: Date;
  decision: string;
  decidedByUserId: string | null;
  decidedAt: Date | null;
  consumedAt: Date | null;
  outcome: string | null;
  reference: string | null;
}): WriteApprovalRecord {
  const decision = DECISIONS.find((d) => d === row.decision);
  if (decision === undefined) throw new Error("A stored decision is unknown.");
  return {
    id: row.id,
    connectorKey: row.connectorKey,
    operation: row.operation,
    previewHash: row.previewHash,
    // The column is Json: it is parsed again on the way out, never trusted.
    command: writeCommandSchema.parse(row.command),
    requestedByUserId: row.requestedByUserId,
    requestedAt: row.requestedAt,
    expiresAt: row.expiresAt,
    decision,
    decidedByUserId: row.decidedByUserId,
    decidedAt: row.decidedAt,
    consumedAt: row.consumedAt,
    outcome: row.outcome,
    reference: row.reference,
  };
}
