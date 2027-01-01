import { SPR_UNIT_COST_PATTERN, type Role } from "@orderpilot/shared";
import { ValidationFailedError } from "../../../common/domain-error.js";
import { maskCost } from "../../governance/domain/masking.js";

export interface CostChoice {
  /** What the person typed, if anything. */
  readonly sent: string | undefined;
  /** What the draft holds for this item already, if anything. */
  readonly kept: string | undefined;
  /** The cost on the item's card, as Business Central has it. */
  readonly onCard: string;
  /** The role of the person who saves. */
  readonly role: Role;
}

const refusal = (path: string, message: string): ValidationFailedError =>
  new ValidationFailedError([{ path, message }]);

/**
 * The unit cost that a draft is saved with: what a person typed, else what the
 * draft has, else the one on the item's card. A role that may not see a cost
 * (ADR 0129) cannot set one either, as with the prices of an order (ADR 0047).
 */
export function unitCostOf({ sent, kept, onCard, role }: CostChoice): string {
  const seesCost = !maskCost(role, "0").masked;
  if (sent !== undefined && !seesCost)
    throw refusal("unitCost", "Your role does not set costs.");
  const cost = sent ?? kept ?? onCard;
  // What was sent or kept has passed this already. A card may have no cost at
  // all, and an amount of nothing would be under every approval limit.
  if (SPR_UNIT_COST_PATTERN.test(cost)) return cost;
  throw seesCost
    ? refusal(
        "unitCost",
        "Business Central has no cost for this item that an SPR can use. Enter one.",
      )
    : refusal(
        "itemNo",
        "Business Central has no cost for this item that an SPR can use, and your role does not set costs.",
      );
}
