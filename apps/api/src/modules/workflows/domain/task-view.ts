import type {
  UnmaskedHandedTask,
  HandedTask,
  Role,
  UnmaskedWorkflowTask,
  WorkflowTask,
} from "@orderpilot/shared";
import { maskAmount } from "../../governance/domain/masking.js";

/**
 * A task's money as a role may see it (#275): the amount and the payment it
 * waits for go through area 4's amount rule, the one the Orders page uses, so
 * a role that cannot see an order's amount there cannot read it on a task
 * either. Mask with the role of the person asking, never the role whose inbox
 * is being read: an approver reading Warehouse's inbox still sees prices. A
 * task with no amount sends none.
 */
function maskedMoney(
  amount: UnmaskedWorkflowTask["amount"],
  expectedPayment: UnmaskedWorkflowTask["expectedPayment"],
  viewer: Role,
) {
  return {
    ...(amount === undefined ? {} : { amount: maskAmount(viewer, amount) }),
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
  return { ...rest, ...maskedMoney(amount, expectedPayment, viewer) };
}

export function toHandedTaskView(
  task: UnmaskedHandedTask,
  viewer: Role,
): HandedTask {
  const { amount, expectedPayment, ...rest } = task;
  return { ...rest, ...maskedMoney(amount, expectedPayment, viewer) };
}
