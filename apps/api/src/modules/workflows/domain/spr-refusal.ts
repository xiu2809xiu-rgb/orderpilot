import type { ErrorCode } from "@orderpilot/shared";
import type { SprCommandType, SprFlowStatus } from "./spr-state-machine.js";

/** The moves a person makes from the SPR's page, once it is submitted. */
export type SprMove = Exclude<
  SprCommandType,
  "SUBMITTED" | "VENDOR_PO_PLACED" | "PLACEMENT_UNDONE"
>;

/** Why a move was refused: the rule for the audit trail, and the words for whoever tried. */
export interface SprRefusal {
  readonly rule: string;
  readonly message: string;
}

const RELOAD = "Reload it to see where it is.";

const OUT_OF_TURN: Readonly<Record<SprMove, string>> = {
  ROUTED: `This SPR is not waiting for the coordinator. ${RELOAD}`,
  APPROVED: `This SPR is not with the approvers, so it cannot be decided. ${RELOAD}`,
  REJECTED: `This SPR is not with the approvers, so it cannot be decided. ${RELOAD}`,
  DECISION_UNDONE: `This SPR has no decision that can still be undone. ${RELOAD}`,
  HANDED_BACK: `Only an approved SPR can be handed back. ${RELOAD}`,
  WITHDRAWN: `This SPR can no longer be withdrawn. ${RELOAD}`,
};

/** For a move that was made on a read somebody else's move had made old. */
export const MOVED_FIRST: SprRefusal = {
  rule: "moved-first",
  message: "Someone else moved this SPR first. Reload it and try again.",
};

/** The state machine's refusal of a move, in words for a person instead of its own names. */
export function sprRefusalOf(
  code: ErrorCode,
  move: SprMove,
  status: SprFlowStatus | null,
): SprRefusal {
  if (code === "FORBIDDEN") {
    // The machine keeps two moves for one person, and no other move is refused so.
    return move === "WITHDRAWN"
      ? {
          rule: "not-the-raiser",
          message:
            "Only the product manager who raised this SPR can withdraw it.",
        }
      : {
          rule: "not-the-decider",
          message: "Only the person who decided this request can undo it.",
        };
  }
  const decides = move === "APPROVED" || move === "REJECTED";
  if (decides && (status === "Approved" || status === "Rejected")) {
    return {
      rule: "already-decided",
      message: "This request already has a decision. Undo it to decide again.",
    };
  }
  return { rule: "out-of-turn", message: OUT_OF_TURN[move] };
}
