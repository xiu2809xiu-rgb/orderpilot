import { Inject, Injectable } from "@nestjs/common";
import type { Role, TwoStepResetNotice } from "@orderpilot/shared";
import { Database } from "../../database/database.js";

const TWO_STEP_RESET = "two-step-reset";

/**
 * The notices that tell one person about their own account (#390). The only
 * kind so far is a reset of their two-step. Whoever resets it writes the
 * notice, and only the person reads it and marks it seen.
 */
@Injectable()
export class AccountNoticeRepository {
  constructor(@Inject(Database) private readonly database: Database) {}

  /**
   * Tells a person that their two-step was turned off, and by which role.
   * Call it inside the reset's own transaction, so that a reset never commits
   * without it, and only when two-step was on: removing a setup nobody
   * confirmed takes nothing away.
   */
  async recordTwoStepReset(userId: string, byRole: Role): Promise<void> {
    await this.database.client.accountNotice.create({
      data: { userId, kind: TWO_STEP_RESET, byRole },
    });
  }

  /**
   * Tells a person that the operator script turned off their two-step (#649).
   * The script has no role, so the row says an operator did it instead. Call
   * it inside the script's transaction, and only when two-step was on.
   */
  async recordTwoStepResetByOperator(userId: string): Promise<void> {
    await this.database.client.accountNotice.create({
      data: { userId, kind: TWO_STEP_RESET, byOperator: true },
    });
  }

  /** The newest reset the person has not marked seen, or null. */
  async newestUnseenTwoStepReset(
    userId: string,
  ): Promise<TwoStepResetNotice | null> {
    const row = await this.database.client.accountNotice.findFirst({
      where: { userId, kind: TWO_STEP_RESET, seenAt: null },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { id: true, createdAt: true, byRole: true, byOperator: true },
    });
    return row
      ? {
          id: row.id,
          at: row.createdAt.toISOString(),
          byOperator: row.byOperator,
          byRole: row.byRole,
        }
      : null;
  }

  /** When one of the person's own reset notices was written; null for anyone else's. */
  async twoStepResetOf(
    id: string,
    userId: string,
  ): Promise<{ createdAt: Date } | null> {
    return this.database.client.accountNotice.findFirst({
      where: { id, userId, kind: TWO_STEP_RESET },
      select: { createdAt: true },
    });
  }

  /**
   * Marks the person's unseen reset notices up to `upTo` seen, never a newer
   * one, which they have not seen yet. Returns how many it marked.
   */
  async markTwoStepResetsSeen(
    userId: string,
    upTo: Date,
    at: Date,
  ): Promise<number> {
    const { count } = await this.database.client.accountNotice.updateMany({
      where: {
        userId,
        kind: TWO_STEP_RESET,
        seenAt: null,
        createdAt: { lte: upTo },
      },
      data: { seenAt: at },
    });
    return count;
  }
}
