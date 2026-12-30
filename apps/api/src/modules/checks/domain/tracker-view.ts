import {
  roleSchema,
  type Role,
  type TrackerOrder,
  type UnmaskedTrackerOrder,
} from "@orderpilot/shared";
import { maskAmount } from "../../governance/domain/masking.js";

/** The role to mask with. Anything that is not a known role is nobody. */
function roleOf(viewer: unknown): Role | null {
  const role = roleSchema.safeParse(viewer);
  return role.success ? role.data : null;
}

/**
 * A tracker row as the person asking may see it (#291). The order's value
 * goes through area 4's amount rule, the one the Orders page and the tasks
 * use, so a role that cannot see an order's value there cannot read it here
 * either. Mask with the role of the person asking, never the role that holds
 * the order. A missing or unknown role is nobody and sees nothing, so a
 * mistake upstream hides a figure and never shows one. It returns a new
 * object and leaves its input alone. A row with no value sends none.
 */
export function toTrackerOrderView(
  row: UnmaskedTrackerOrder,
  viewer: unknown,
): TrackerOrder {
  const { amount, ...rest } = row;
  return amount === undefined
    ? rest
    : { ...rest, amount: maskAmount(roleOf(viewer), amount) };
}

/**
 * True when the person asking cannot see an order's value. The list then
 * cannot be sorted by it either, because the order of hidden values would
 * give them away.
 */
export function amountHiddenFrom(viewer: unknown): boolean {
  return maskAmount(roleOf(viewer), "0").masked;
}
