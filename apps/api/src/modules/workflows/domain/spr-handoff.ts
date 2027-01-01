import type {
  HandoffAnswer,
  HandoffPerson,
  HandoffRequest,
} from "../../orders/domain/order-handoff.js";
import type { SprSubmission } from "./stock-spr.js";

/**
 * Someone submitted an SPR, or sent a rejected one again. It names no
 * order: what an order is short of is only a hint beside the item (A-52).
 */
export interface SprSubmitted extends SprSubmission {
  /** From `RecordNumberService`. A corrected SPR keeps its number. */
  readonly recordNo: string;
  readonly submittedBy: HandoffPerson;
  /** Where the call came from, so the audit row leads back to the request. */
  readonly request: HandoffRequest;
}

/**
 * How the SPR form (area 1, P-60) hands an SPR to its flow. Area 2 declares this
 * port and binds it in `WorkflowsModule`, because the form's module imports that
 * one and never the other way round (Richie, #251).
 *
 * - **Permission.** Check it in your route (`spr.raise`): this takes the SPR
 *   from whoever you name, whatever their role. Only they can withdraw it.
 * - **Transaction.** Call it inside your own: it joins that one, so your draft
 *   and the SPR are stored together or not at all.
 * - **Repeats.** A submission number that was taken before answers `none` and
 *   changes nothing, whatever else the call says. A late repeat of the first is
 *   therefore never taken for the correction.
 * - **Corrections.** After a rejection, and only then, the next submission
 *   number starts a new round: it goes to the coordinator again.
 * - **Refusals.** A `DomainError`, which rolls your write back. Its words go to
 *   whoever submitted, whatever they may see, so they name no cost or amount. An
 *   audit row written in here would roll back too, so write the refusal's own
 *   row after the rollback, as ADR 0073 does for an order.
 *
 * `spr-handoff.contract.ts` holds the checks that any implementation can run.
 */
export abstract class SprHandoff {
  abstract submitted(fact: SprSubmitted): Promise<HandoffAnswer>;
}
