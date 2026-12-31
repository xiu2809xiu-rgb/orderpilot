import { Inject, Injectable, Logger } from "@nestjs/common";
import {
  SPR_DECISION_UNDONE_MESSAGE,
  type ErrorCode,
  type SprDecisionResult,
  type SprDecisionUndoResult,
  type SprMoveResult,
} from "@orderpilot/shared";
import { AuditService } from "../../audit/audit.service.js";
import type { AuthContext } from "../../auth/auth-context.js";
import { DomainError, NotFoundError } from "../../common/domain-error.js";
import { AppConfig } from "../../config/app-config.js";
import { Database } from "../../database/database.js";
import {
  AuthorisationService,
  type RequestInfo,
} from "../governance/authorisation.service.js";
import { actorOf } from "./actor-of.js";
import type { KeepAnswer } from "./command-replay.service.js";
import { sprStageOf } from "./domain/spr-flow.js";
import {
  MOVED_FIRST,
  sprRefusalOf,
  type SprMove,
  type SprRefusal,
} from "./domain/spr-refusal.js";
import {
  SprStateMachine,
  type SprCommand,
  type SprFlowStatus,
  type SprTransitionResult,
} from "./domain/spr-state-machine.js";
import type { SprRouting, StockSpr } from "./domain/stock-spr.js";
import { SprRoutingService } from "./spr-routing.service.js";
import {
  StockSprRepository,
  type StoredStockSpr,
} from "./stock-spr.repository.js";

export const SPR_ROUTED_MESSAGE = "Sent to the approvers.";
export const SPR_HANDED_BACK_MESSAGE = "Handed back to the product manager.";
export const SPR_WITHDRAWN_MESSAGE = "Withdrawn.";
/** No order waits on this SPR, so it does not say that one has moved. */
export const STOCK_SPR_DECIDED_MESSAGE = "Recorded. The SPR has moved on.";

type SprMoveCommand = Extract<SprCommand, { type: SprMove }>;

/** Who makes a move, from which request, and when. */
export interface SprMoveBy {
  readonly auth: AuthContext;
  readonly info: RequestInfo;
  readonly now: Date;
}

/** What a move writes beside the SPR's new status, in the same transaction. */
interface MoveWrites {
  readonly change?: (spr: StockSpr, by: SprRouting) => StockSpr;
  /** What the audit row says beside the statuses. It is asked once the move is allowed. */
  readonly details?: (stored: StoredStockSpr) => Promise<object> | object;
  /** Keeps the answer for a retry with the same Idempotency-Key. */
  readonly keep?: () => Promise<void>;
}

interface MoveRules {
  /** What area 4's policy is asked. The machine alone keeps a withdrawal, for its raiser. */
  readonly asks: "spr.route" | "spr.approve" | null;
  readonly action: string;
  readonly summary: (name: string, recordNo: string) => string;
}

const MOVES: Readonly<Record<SprMove, MoveRules>> = {
  ROUTED: {
    asks: "spr.route",
    action: "workflows.spr.routed",
    summary: (name, no) => `${name} sent ${no} to the approvers`,
  },
  APPROVED: {
    asks: "spr.approve",
    action: "workflows.spr.approved",
    summary: (name, no) => `${name} approved ${no}`,
  },
  REJECTED: {
    asks: "spr.approve",
    action: "workflows.spr.rejected",
    summary: (name, no) => `${name} rejected ${no}`,
  },
  DECISION_UNDONE: {
    asks: "spr.approve",
    action: "workflows.spr.decision-undone",
    summary: (name, no) => `${name} undid the decision on ${no}`,
  },
  HANDED_BACK: {
    asks: "spr.route",
    action: "workflows.spr.handed-back",
    summary: (name, no) => `${name} handed ${no} back to the product manager`,
  },
  WITHDRAWN: {
    asks: null,
    action: "workflows.spr.withdrawn",
    summary: (name, no) => `${name} withdrew ${no}`,
  },
};

/**
 * Moves an SPR that has a flow of its own (#251, point 1). For each move the
 * state machine says whether it can follow, area 4's policy says who may make
 * it, and one transaction stores the status, the record and the audit row. A
 * refusal changes nothing and is audited. No order is ever touched.
 *
 * The amount, the requester and who routed it come from the SPR's own record,
 * never from the request, so nobody can talk their way past a rule.
 */
@Injectable()
export class SprFlowService {
  private readonly logger = new Logger(SprFlowService.name);
  private readonly machine = new SprStateMachine();

  constructor(
    @Inject(StockSprRepository) private readonly sprs: StockSprRepository,
    @Inject(SprRoutingService) private readonly routing: SprRoutingService,
    @Inject(AuthorisationService)
    private readonly policy: AuthorisationService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(Database) private readonly database: Database,
    @Inject(AppConfig) private readonly config: AppConfig,
  ) {}

  /** Whether this SPR has a flow of its own. A sample's has not: its order's decides. */
  async runs(recordNo: string): Promise<boolean> {
    return (await this.sprs.find(recordNo)) !== null;
  }

  /** The coordinator sends it to the approvers. */
  async route(recordNo: string, by: SprMoveBy): Promise<SprMoveResult> {
    const { state } = await this.move(recordNo, { type: "ROUTED" }, by, {
      change: (spr, routed) => ({ ...spr, routed }),
    });
    return movedTo(recordNo, state.status, SPR_ROUTED_MESSAGE);
  }

  /** The coordinator hands an approved one back, for its vendor PO. */
  async handBack(recordNo: string, by: SprMoveBy): Promise<SprMoveResult> {
    const { state } = await this.move(recordNo, { type: "HANDED_BACK" }, by);
    return movedTo(recordNo, state.status, SPR_HANDED_BACK_MESSAGE);
  }

  /** Whoever raised it takes it back, up to its approval. It cannot be undone. */
  async withdraw(
    recordNo: string,
    reason: string,
    by: SprMoveBy,
  ): Promise<SprMoveResult> {
    const command = { type: "WITHDRAWN", reason } as const;
    const { state } = await this.move(recordNo, command, by, {
      details: () => ({ reason }),
    });
    return movedTo(recordNo, state.status, SPR_WITHDRAWN_MESSAGE);
  }

  async decide(
    recordNo: string,
    { outcome, comment }: Pick<SprDecisionResult, "outcome" | "comment">,
    by: SprMoveBy,
    keep: KeepAnswer<SprDecisionResult>,
  ): Promise<SprDecisionResult> {
    const answer: SprDecisionResult = {
      applied: true,
      message: STOCK_SPR_DECIDED_MESSAGE,
      recordNo,
      outcome,
      comment,
    };
    await this.move(
      recordNo,
      outcome === "approved"
        ? { type: "APPROVED" }
        : { type: "REJECTED", reason: comment },
      by,
      {
        change: (spr, decided) => ({
          ...spr,
          decision: { ...decided, outcome, comment },
        }),
        details: async (stored) => ({
          outcome,
          comment,
          group: await this.judgedAgainst(stored),
        }),
        keep: () => keep(answer),
      },
    );
    return answer;
  }

  /** Whoever decided it takes that back, until it is handed back or corrected. */
  async undo(
    recordNo: string,
    by: SprMoveBy,
    keep: KeepAnswer<SprDecisionUndoResult>,
  ): Promise<SprDecisionUndoResult> {
    const answer: SprDecisionUndoResult = {
      applied: true,
      message: SPR_DECISION_UNDONE_MESSAGE,
      recordNo,
    };
    await this.move(recordNo, { type: "DECISION_UNDONE" }, by, {
      change: (spr) => ({ ...spr, decision: null }),
      details: ({ spr }) => ({ undone: spr.decision }),
      keep: () => keep(answer),
    });
    return answer;
  }

  private async move(
    recordNo: string,
    command: SprMoveCommand,
    by: SprMoveBy,
    { change, details, keep }: MoveWrites = {},
  ): Promise<SprTransitionResult> {
    const { auth, now } = by;
    const stored = await this.storedFor(recordNo, command.type, by);
    const result = await this.decided(stored, command, by);
    // Before the transaction, so that the audit row of a refusal outlives it.
    await this.askPolicy(stored, command.type, by);

    const { from, to } = result.event;
    const changes = { from, to, ...(await details?.(stored)) };
    const acted = {
      byUserId: auth.user.id,
      by: auth.user.displayName,
      at: now.toISOString(),
    };
    const spr = change ? change(stored.spr, acted) : stored.spr;
    const saved = await this.database.transaction(async () => {
      if (!(await this.sprs.save(stored, result, spr))) return false;
      await keep?.();
      // Last, because the trail has one lock and this holds it until the commit.
      const { action, summary } = MOVES[command.type];
      await this.record(recordNo, by, {
        action,
        summary: summary(auth.user.displayName, recordNo),
        changes,
      });
      return true;
    });
    if (!saved) {
      const tried = { move: command.type, from };
      throw await this.refused(recordNo, tried, by, "CONFLICT", MOVED_FIRST);
    }
    return result;
  }

  /** Role first, so that one which may not act learns nothing, not even whether it exists. */
  private async storedFor(
    recordNo: string,
    move: SprMove,
    by: SprMoveBy,
  ): Promise<StoredStockSpr> {
    const stored = await this.sprs.find(recordNo);
    const from = stored?.state.status ?? null;
    if (!this.machine.mayMake(move, actorOf(by.auth))) {
      throw await this.refused(recordNo, { move, from }, by, "FORBIDDEN");
    }
    if (!stored) {
      throw new NotFoundError(`Stock purchase requisition ${recordNo}`);
    }
    return stored;
  }

  private async decided(
    { recordNo, state }: StoredStockSpr,
    command: SprMoveCommand,
    by: SprMoveBy,
  ): Promise<SprTransitionResult> {
    try {
      return this.machine.apply(state, command, actorOf(by.auth), by.now);
    } catch (error) {
      if (!(error instanceof DomainError)) throw error;
      const tried = { move: command.type, from: state.status };
      throw await this.refused(recordNo, tried, by, error.code);
    }
  }

  /** Area 4's policy audits its own refusals. */
  private async askPolicy(
    { recordNo, state, spr }: StoredStockSpr,
    move: SprMove,
    { auth, info, now }: SprMoveBy,
  ): Promise<void> {
    const { asks } = MOVES[move];
    if (asks === null) return;
    await this.policy.enforce(
      {
        actor: { userId: auth.user.id, role: auth.user.role },
        action: asks,
        resource: { type: "Spr", id: recordNo },
        // Routing decides nothing, so it names no requester: the policy keeps
        // whoever raised a request from every action that names them.
        ...(asks === "spr.approve"
          ? {
              amount: spr.amount,
              requesterUserId: state.raisedByUserId,
              earlierDuties: spr.routed
                ? { "spr.route": spr.routed.byUserId }
                : {},
            }
          : {}),
      },
      info,
      now,
    );
  }

  /** Who could decide it at this moment, so an audit pack can say why this person could (#368). */
  private async judgedAgainst({ state, spr }: StoredStockSpr) {
    const { approvers } = await this.routing.groupOf({
      requesterUserId: state.raisedByUserId,
      amount: spr.amount,
    });
    return {
      // The group knows who raised it and not who routed it, whom the policy refuses too.
      approverIds: approvers
        .map((approver) => approver.userId)
        .filter((userId) => userId !== spr.routed?.byUserId),
      limitsOn: this.config.governance.approvalLimits,
    };
  }

  /**
   * Audits a refusal and gives the error to throw, in words for a person. If the
   * row cannot be written, they are refused all the same (ADR 0012).
   */
  private async refused(
    recordNo: string,
    { move, from }: { move: SprMove; from: SprFlowStatus | null },
    by: SprMoveBy,
    code: ErrorCode,
    { rule, message }: SprRefusal = sprRefusalOf(code, move, from),
  ): Promise<DomainError> {
    try {
      await this.record(recordNo, by, {
        action: "workflows.spr.refused",
        summary: `${by.auth.user.displayName} was refused on ${recordNo}: ${message}`,
        changes: { rule, event: move, from },
      });
    } catch (error) {
      this.logger.error(
        { traceId: by.info.traceId, err: error },
        "Could not audit a refused SPR move",
      );
    }
    return new DomainError(code, message);
  }

  private async record(
    recordNo: string,
    { auth, info }: SprMoveBy,
    row: { action: string; summary: string; changes: Record<string, unknown> },
  ): Promise<void> {
    await this.audit.record({
      actor: { kind: "user", userId: auth.user.id, role: auth.user.role },
      entityType: "Spr",
      entityId: recordNo,
      ...row,
      ip: info.ip,
      traceId: info.traceId,
    });
  }
}

function movedTo(
  recordNo: string,
  status: SprFlowStatus,
  message: string,
): SprMoveResult {
  return { applied: true, message, recordNo, stage: sprStageOf(status) };
}
