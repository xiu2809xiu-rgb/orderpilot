import { randomUUID } from "node:crypto";
import type { AuditService } from "../../audit/audit.service.js";
import type { Database } from "../../database/database.js";
import type { AccountNoticeRepository } from "../../modules/governance/account-notice.repository.js";
import type { RefreshTokenRepository } from "../../sessions/refresh-token.repository.js";
import type { TwoStepRepository } from "../../two-step/two-step.repository.js";
import type { UserRepository } from "../user.repository.js";

export const SCRIPT_NAME = "two-step:reset";
/** The name the audit view shows for the actor, so a reader finds the script. */
export const ACTOR_NAME = `operator script ${SCRIPT_NAME}`;

export type TwoStepFound = "active" | "pending" | "none";

export type OperatorResetResult =
  | { readonly outcome: "unknown-email"; readonly email: string }
  | {
      readonly outcome: "checked";
      readonly email: string;
      readonly found: TwoStepFound;
      readonly sessionsEnded: number;
    };

/**
 * Clears one account's two-step for an operator who has lost every other way
 * in. It mirrors what an administrator's reset does, but it works in
 * production on purpose and its actor is the script (ADR 0080). It is
 * constructed by hand from the repositories, so the web app never exposes it.
 */
export class TwoStepOperatorReset {
  constructor(
    private readonly users: UserRepository,
    private readonly twoStep: TwoStepRepository,
    private readonly tokens: RefreshTokenRepository,
    private readonly audit: AuditService,
    private readonly database: Database,
    private readonly notices: AccountNoticeRepository,
  ) {}

  async run(email: string): Promise<OperatorResetResult> {
    const user = await this.users.findByEmail(email);
    const shown = email.toLowerCase();
    if (user === null) return { outcome: "unknown-email", email: shown };
    return this.database.transaction(async () => {
      const row = await this.twoStep.lockForUse(user.id);
      if (row === null) {
        return {
          outcome: "checked",
          email: shown,
          found: "none",
          sessionsEnded: 0,
        } as const;
      }
      const active = row.status === "ACTIVE";
      // The row's challenges, recovery codes and lock go with it.
      await this.twoStep.deleteForUser(user.id);
      // A pending setup guards nothing, so the sessions stay, as in the route.
      const sessionsEnded = active
        ? await this.tokens.revokeAllForUser(
            user.id,
            "two-step-reset",
            new Date(),
          )
        : 0;
      await this.audit.record({
        actor: { kind: "system", name: ACTOR_NAME },
        action: "user.two-step-reset",
        entityType: "User",
        entityId: user.id,
        summary: active
          ? `Two-step verification was reset by the operator script ${SCRIPT_NAME}`
          : `A pending two-step setup was removed by the operator script ${SCRIPT_NAME}`,
        changes: active
          ? { sessionsEnded }
          : { wasOn: false, pendingRemoved: true },
        ip: null,
        traceId: `operator-${randomUUID()}`,
      });
      // In this transaction, so the reset never commits without telling the
      // person (#649). A pending setup took nothing away, so, as in the
      // route, it tells no one.
      if (active) await this.notices.recordTwoStepResetByOperator(user.id);
      return {
        outcome: "checked",
        email: shown,
        found: active ? "active" : "pending",
        sessionsEnded,
      } as const;
    });
  }
}
