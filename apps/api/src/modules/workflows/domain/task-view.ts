import type {
  UnmaskedHandedTask,
  HandedTask,
  Role,
  UnmaskedWorkflowTask,
  WorkflowTask,
} from "@orderpilot/shared";
import { maskAmount, maskCost } from "../../governance/domain/masking.js";
import { TASK_AMOUNT_BASIS } from "./task-amounts.js";

/**
 * A task's money as a role may see it (#275): the amount and the payment it
 * waits for go through area 4's amount rule, the one the Orders page uses, so
 * a role that cannot see an order's amount there cannot read it on a task
 * either. An SPR task's amount is its SPR's, built from the item's cost, so it
 * goes through the item cost's rule instead, as on the SPR's own page (#382).
 * Mask with the role of the person asking, never the role whose inbox is
 * being read: an approver reading Warehouse's inbox still sees prices. A task
 * with no amount sends none.
 */
function maskedMoney(
  kind: UnmaskedWorkflowTask["kind"],
  amount: UnmaskedWorkflowTask["amount"],
  expectedPayment: UnmaskedWorkflowTask["expectedPayment"],
  viewer: Role,
) {
  const maskTaskAmount =
    TASK_AMOUNT_BASIS[kind] === "cost" ? maskCost : maskAmount;
  return {
    ...(amount === undefined ? {} : { amount: maskTaskAmount(viewer, amount) }),
    ...(expectedPayment === undefined
      ? {}
      : {
          expectedPayment: {
            ...expectedPayment,
            amount: maskAmount(viewer, expectedPayment.amount),
          },
        }),
  };
}

export function toTaskView(
  task: UnmaskedWorkflowTask,
  viewer: Role,
): WorkflowTask {
  const { amount, expectedPayment, ...rest } = task;
  return {
    ...rest,
    ...maskedMoney(task.kind, amount, expectedPayment, viewer),
  };
}

export function toHandedTaskView(
  task: UnmaskedHandedTask,
  viewer: Role,
): HandedTask {
  const { amount, expectedPayment, ...rest } = task;
  return {
    ...rest,
    ...maskedMoney(task.kind, amount, expectedPayment, viewer),
  };
}
