import { ROLES, type Role } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { ValidationFailedError } from "../../../common/domain-error.js";
import { unitCostOf, type CostChoice } from "./spr-cost.js";

const choice = (patch: Partial<CostChoice> = {}): CostChoice => ({
  sent: undefined,
  kept: undefined,
  onCard: "12.34",
  role: "PRODUCT_MANAGER",
  ...patch,
});

/** Where a refusal points and what it says, or null when a cost was given. */
function refusalOf(patch: Partial<CostChoice>) {
  try {
    unitCostOf(choice(patch));
    return null;
  } catch (error) {
    if (error instanceof ValidationFailedError) return error.details?.[0];
    throw error;
  }
}

const SEES_COST: readonly Role[] = [
  "PRODUCT_MANAGER",
  "APPROVER",
  "FINANCE",
  "MANAGEMENT",
];

describe("the cost that a draft is saved with", () => {
  it("is what was typed, else what the draft has, else the item card's", () => {
    expect(unitCostOf(choice())).toBe("12.34");
    expect(unitCostOf(choice({ kept: "11.00" }))).toBe("11.00");
    expect(unitCostOf(choice({ kept: "11.00", sent: "9.50" }))).toBe("9.50");
    expect(unitCostOf(choice({ sent: "9.50" }))).toBe("9.50");
  });

  it("is set by exactly the roles that may see one", () => {
    for (const role of ROLES)
      expect(refusalOf({ sent: "9.50", kept: "11.00", role }), role).toEqual(
        SEES_COST.includes(role)
          ? null
          : { path: "unitCost", message: "Your role does not set costs." },
      );
  });

  it("is the card's or the draft's for a role that may not see one and sends none", () => {
    for (const role of ROLES.filter((one) => !SEES_COST.includes(one))) {
      expect(unitCostOf(choice({ role })), role).toBe("12.34");
      expect(unitCostOf(choice({ role, kept: "11.00" })), role).toBe("11.00");
    }
  });

  it.each(["0", "0.00", "", "-1.00", "1000000.00", "1.999"])(
    "is not taken from a card that says %j: somebody who may types it",
    (onCard) => {
      expect(refusalOf({ onCard })).toEqual({
        path: "unitCost",
        message:
          "Business Central has no cost for this item that an SPR can use. Enter one.",
      });
      expect(unitCostOf(choice({ onCard, sent: "9.50" }))).toBe("9.50");
      expect(unitCostOf(choice({ onCard, kept: "11.00" }))).toBe("11.00");
    },
  );

  it("points a role that types no cost to the item, and not to a field it does not have", () => {
    expect(refusalOf({ onCard: "0.00", role: "SUPPORT" })).toEqual({
      path: "itemNo",
      message:
        "Business Central has no cost for this item that an SPR can use, and your role does not set costs.",
    });
  });
});
