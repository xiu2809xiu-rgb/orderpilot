import { Inject, Injectable } from "@nestjs/common";
import type { Role } from "@orderpilot/shared";
import {
  sprDecisionOf,
  sprStageOf,
  type SprDecision,
  type SprStage,
} from "./domain/spr-flow.js";
import { sprWaitingOnOf } from "./domain/spr-state-machine.js";
import { StockSprRepository } from "./stock-spr.repository.js";

/** Where an SPR stands, for a page of area 1 that lists it. Times are ISO strings. */
export interface SprStanding {
  readonly stage: SprStage;
  /** Approved and rejected are both the stage `decided`, and wait for different things. */
  readonly decision: SprDecision | null;
  /** The team that holds it; null once nothing is left to do on it. */
  readonly heldBy: Role | null;
  /** When it entered this stage: how long it has been stuck. */
  readonly since: string;
  /** When that team's step is due, which may be past; null once nothing is left to do. */
  readonly dueAt: string | null;
  readonly open: boolean;
}

/**
 * Who holds each SPR, for the list of SPRs (P-60) and the item page (#251,
 * point 1). It carries no cost, so it needs no masking.
 */
@Injectable()
export class WorkflowSprStatusReader {
  constructor(
    @Inject(StockSprRepository) private readonly sprs: StockSprRepository,
  ) {}

  /**
   * By SPR number. A draft that nobody submitted is left out, and so is a
   * sample, whose SPR belongs to its order. Asking about none costs nothing.
   */
  async standingOf(
    recordNos: readonly string[],
  ): Promise<ReadonlyMap<string, SprStanding>> {
    if (recordNos.length === 0) return new Map();
    const found = await this.sprs.findStates(recordNos);
    return new Map(
      found.map(({ recordNo, state, dueAt }) => {
        const waitingOn = sprWaitingOnOf(state);
        return [
          recordNo,
          {
            stage: sprStageOf(state.status),
            decision: sprDecisionOf(state),
            heldBy: waitingOn?.role ?? null,
            since: state.enteredAt,
            dueAt: dueAt?.toISOString() ?? null,
            open: waitingOn !== null,
          },
        ];
      }),
    );
  }
}
