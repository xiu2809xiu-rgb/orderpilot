import {
  roleSchema,
  type OrderFlow,
  type UnmaskedOrderFlow,
} from "@orderpilot/shared";
import { maskAmount } from "../../governance/domain/masking.js";

/**
 * An order's flow as a role may see it (#275): the amount due and each
 * confirmed amount go through area 4's amount rule, the one the Orders page
 * uses, so a role that cannot see an order's amount there cannot read it here
 * either. The bank reference follows the same rule: a person types it, so it
 * can hold a figure. Mask with the role of the person asking. A missing or
 * unknown role is nobody and sees nothing, so a mistake upstream hides a
 * figure and never shows one. It returns a new object and leaves its input
 * alone.
 */
export function maskFlow(flow: UnmaskedOrderFlow, viewer: unknown): OrderFlow {
  const role = roleSchema.safeParse(viewer);
  const seen = role.success ? role.data : null;
  const { amountDue, confirmations, ...rest } = flow.payment;
  return {
    ...flow,
    payment: {
      ...rest,
      amountDue: amountDue === null ? null : maskAmount(seen, amountDue),
      confirmations: confirmations.map(({ amount, reference, ...paid }) => ({
        ...paid,
        amount: maskAmount(seen, amount),
        reference: maskAmount(seen, reference),
      })),
    },
  };
}
