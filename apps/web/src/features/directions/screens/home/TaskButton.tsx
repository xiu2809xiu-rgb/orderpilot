import type { WorkflowTask } from "@orderpilot/shared";
import { ArrowRight, Check, ClipboardPlus } from "lucide-react";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { ProgressButton } from "@/components/common/ProgressButton";
import { Button } from "@/components/ui/button";
import { TaskTip } from "./TaskTip";
import { sprHref, stepsHref, useOrderLinks } from "./homeLinks";
import { canComplete } from "./useCompleteTask";

/**
 * The one button of the task in hand. A task that one click does has that
 * button; any other opens its record, where it is reviewed or decided. An SPR
 * is never approved from here, and a payment is never confirmed from here: the
 * button opens the form that asks for the amount, the bank reference and the
 * date. A stock check opens the order's steps page, where the product manager
 * answers it. A revised PO is asked for in a message to the customer, which
 * finishes the task when it is sent; only who may not write one marks it as
 * asked here. The task that confirms the fields read from a PO is on sample
 * orders alone, whose documents were never uploaded, so that button only opens
 * the order and says nothing of a review. It carries the task's id and order as
 * data attributes, which the focus and the tests find it by.
 */
export function TaskButton({
  task,
  busy,
  filled,
  onComplete,
}: {
  task: WorkflowTask;
  busy: boolean;
  /** The one filled button of the page, for a role with no filled button of its own. */
  filled: boolean;
  onComplete: () => void;
}) {
  const { t } = useTranslation("directions-home");
  const links = useOrderLinks();
  const recordsId = useId();
  const order = task.orderNo;
  const ask =
    task.kind === "REQUEST_PO_REVISION" && order
      ? links.revisedPo(order)
      : null;
  const marks = canComplete(task) && !ask;
  const verb =
    marks && task.kind === "REQUEST_PO_REVISION"
      ? t("needs.markAsked")
      : t(`needs.actions.${task.kind}`);
  const label = t("needs.actionOn", {
    action: verb,
    order: order ?? task.ref?.recordNo ?? "",
  });
  const paying = task.kind === "CONFIRM_PAYMENT";
  // The button says what it records, and a screen reader hears what it does not do.
  // The payment link says what its form asks for, and the link to a message that
  // nothing leaves before it is read.
  const records = ask
    ? t("needs.records.REQUEST_PO_REVISION")
    : t(
        `needs.records.${task.kind === "RAISE_SPR" || paying ? task.kind : "default"}`,
      );
  const explains = paying || ask !== null;
  const look = {
    variant: filled ? "default" : "outline",
    size: "lg",
    className: "w-full sm:w-auto",
  } as const;
  const hooks = {
    "data-task-action": true,
    "data-task-id": task.id,
    "data-order": order ?? undefined,
  };

  if (marks) {
    const Icon = task.kind === "RAISE_SPR" ? ClipboardPlus : Check;
    return (
      <TaskTip hint={records} beside className="w-full sm:w-auto">
        <ProgressButton
          {...look}
          {...hooks}
          progress={busy ? "working" : "idle"}
          aria-label={label}
          aria-describedby={recordsId}
          onClick={onComplete}
        >
          <Icon aria-hidden="true" />
          {verb}
          <span id={recordsId} className="sr-only">
            {records}
          </span>
        </ProgressButton>
      </TaskTip>
    );
  }

  // An SPR opens on its own page, where it is decided; a payment opens the form
  // on the order's steps page, and the stock check the question there; the
  // request for a revised PO its message; the rest open their order.
  const onSteps = paying || task.kind === "CHECK_STOCK";
  const href = task.ref
    ? sprHref(task.ref.recordNo)
    : order
      ? (ask ?? (onSteps ? stepsHref(order) : links.order(order)))
      : null;
  if (!href) return null;
  return (
    <TaskTip
      hint={records}
      enabled={explains}
      beside
      className="w-full sm:w-auto"
    >
      <Button asChild {...look}>
        <Link
          to={href}
          {...hooks}
          aria-label={label}
          aria-describedby={explains ? recordsId : undefined}
        >
          {verb}
          <ArrowRight aria-hidden="true" />
          {explains ? (
            <span id={recordsId} className="sr-only">
              {records}
            </span>
          ) : null}
        </Link>
      </Button>
    </TaskTip>
  );
}
