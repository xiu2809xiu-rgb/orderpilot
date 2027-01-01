import type { WorkflowTask } from "@orderpilot/shared";
import { useTranslation } from "react-i18next";
import {
  sprHref,
  stepsHref,
  useOrderLinks,
} from "@/features/directions/screens/home/homeLinks";

/**
 * The kinds finished on the order's steps page: it holds the payment form, the
 * stock-check question, and Support's cancel of an order short on stock.
 */
const ON_STEPS: ReadonlySet<WorkflowTask["kind"]> = new Set([
  "CONFIRM_PAYMENT",
  "CHECK_STOCK",
  "REQUEST_PO_REVISION",
]);

/**
 * Where a task leads (#290) and what its button says: an SPR task to the SPR,
 * one finished on the steps page to that page, and the rest to the order's own
 * page, or the nearest page the role may open. A revised PO is asked for in a
 * message, so whoever may write one goes straight to it (#228).
 */
export function useTaskTarget(
  task: WorkflowTask,
): { to: string; label: string } | null {
  const { t } = useTranslation("workflows");
  const { t: tHome } = useTranslation("directions-home");
  const links = useOrderLinks();
  if (task.ref) {
    return { to: sprHref(task.ref.recordNo), label: t("task.openRequest") };
  }
  if (!task.orderNo) return null;
  const message =
    task.kind === "REQUEST_PO_REVISION" ? links.revisedPo(task.orderNo) : null;
  return {
    to:
      message ??
      (ON_STEPS.has(task.kind)
        ? stepsHref(task.orderNo)
        : links.order(task.orderNo)),
    // Home's own words where the button leads to a form or a message.
    label:
      message || task.kind === "CONFIRM_PAYMENT"
        ? tHome(`needs.actions.${task.kind}`)
        : t("task.openOrder"),
  };
}
