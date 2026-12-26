import {
  roleSchema,
  type Role,
  type SprDetail,
  type UnmaskedSprDetail,
} from "@orderpilot/shared";
import { maskCost } from "../../governance/domain/masking.js";

/** The role to mask with. Anything that is not a known role is nobody. */
function roleOf(viewer: unknown): Role | null {
  const role = roleSchema.safeParse(viewer);
  return role.success ? role.data : null;
}

/**
 * An SPR as the person asking may see it (#382). Its unit cost and its amount,
 * the quantity times that cost, go through area 4's item cost rule, the one
 * the Items page uses, so a role that cannot see an item's cost there cannot
 * read it here either. Mask with the role of the person asking, never the
 * requester's: the product manager who raised it sees costs, and Support,
 * reading the same SPR, does not. A missing or unknown role is nobody and
 * sees nothing, so a mistake upstream hides a figure and never shows one. It
 * returns a new object and leaves its input alone.
 */
export function toSprView(spr: UnmaskedSprDetail, viewer: unknown): SprDetail {
  const role = roleOf(viewer);
  return {
    ...spr,
    unitCost: maskCost(role, spr.unitCost),
    amount: maskCost(role, spr.amount),
  };
}
