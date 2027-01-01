import { Inject, Injectable } from "@nestjs/common";
import { AuditService } from "../../audit/audit.service.js";
import { ConflictError, DomainError } from "../../common/domain-error.js";
import { Database } from "../../database/database.js";
import type { HandoffAnswer } from "../orders/domain/order-handoff.js";
import type { OrderActor } from "./domain/order-state-machine.js";
import { SprHandoff, type SprSubmitted } from "./domain/spr-handoff.js";
import {
  SprStateMachine,
  type SprTransitionResult,
} from "./domain/spr-state-machine.js";
import { stockSprOf } from "./domain/stock-spr.js";
import { SprTaskService } from "./spr-task.service.js";
import {
  StockSprRepository,
  type StoredStockSpr,
} from "./stock-spr.repository.js";

const NONE: HandoffAnswer = { effect: "none" };
const APPLIED: HandoffAnswer = { effect: "applied" };

/**
 * Area 2's side of `SprHandoff`: a first submission starts the SPR's own flow
 * with the coordinator, and a correction of a rejected one starts it again.
 * Either opens the coordinator's task.
 *
 * It runs inside the caller's transaction, so it asks no policy (which throws
 * inside one): the caller's route has checked the permission, and only the role is
 * checked again here. A refusal is not audited, because its row would roll back.
 */
@Injectable()
export class WorkflowSprHandoff extends SprHandoff {
  private readonly machine = new SprStateMachine();

  constructor(
    @Inject(StockSprRepository) private readonly sprs: StockSprRepository,
    @Inject(SprTaskService) private readonly tasks: SprTaskService,
    @Inject(Database) private readonly database: Database,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {
    super();
  }

  async submitted(fact: SprSubmitted): Promise<HandoffAnswer> {
    const { recordNo, request, ...submission } = fact;
    const { submissionNo, submittedAt, submittedBy } = submission;
    const actor: OrderActor = { kind: "user", ...submittedBy };
    // Before the read, so that another role learns nothing about the SPR.
    if (!this.machine.mayMake("SUBMITTED", actor)) {
      throw new DomainError(
        "FORBIDDEN",
        "Only a product manager can submit an SPR.",
      );
    }

    const stored = await this.sprs.find(recordNo);
    const last = stored?.spr.submissionNo ?? 0;
    if (stored && submissionNo <= last) return NONE;
    if (submissionNo !== last + 1) {
      throw new ConflictError(
        "An earlier submission of this SPR is missing, so this one cannot be taken.",
      );
    }

    const move = this.moveOf(stored, actor, submittedAt);
    const spr = stockSprOf(submission);
    await this.database.transaction(async () => {
      if (!stored) await this.sprs.insert(recordNo, move, spr);
      else if (!(await this.sprs.save(stored, move, spr))) {
        throw new ConflictError(
          "Someone else moved this SPR first. Reload it and try again.",
        );
      }
      await this.tasks.follow(recordNo, move);
      // Last, because the trail has one lock and this holds it until the commit.
      await this.audit.record({
        actor: {
          kind: "user",
          userId: submittedBy.userId,
          role: submittedBy.role,
        },
        action: "workflows.spr.submitted",
        entityType: "Spr",
        entityId: recordNo,
        summary: `${submittedBy.name} submitted ${recordNo}`,
        changes: { submissionNo, from: move.event.from, to: move.event.to },
        ip: request.ip,
        traceId: request.traceId,
      });
    });
    return APPLIED;
  }

  /** The machine's answer, with its refusal in words for whoever submitted. */
  private moveOf(
    stored: StoredStockSpr | null,
    actor: OrderActor,
    at: Date,
  ): SprTransitionResult {
    if (!stored) return this.machine.start(actor, at);
    try {
      return this.machine.apply(stored.state, { type: "SUBMITTED" }, actor, at);
    } catch (error) {
      if (!(error instanceof ConflictError)) throw error;
      throw new ConflictError(
        "Only a rejected SPR can be corrected and sent again. Reload it to see where it is.",
      );
    }
  }
}
