import { compareDecimal, type WorkflowTask } from "@orderpilot/shared";
import { useTranslation } from "react-i18next";
import { formatMoney } from "@/lib/format";
import { Amount } from "../orders/Amount";

type Money = NonNullable<WorkflowTask["amount"]>;

function shown(field: Money | undefined): string | null {
  return field && !field.masked ? field.value : null;
}

/**
 * The money on a task, with what it is said in small words before the figure:
 * the SPR's own amount on an SPR task, what is due (and the order's total
 * after it, so a person never confirms a part believing it is the whole) on a
 * payment, and otherwise the order's value. The server masks each figure for
 * the role asking (#275), so a role whose prices are masked gets no figure at
 * all, and sees the Orders page's mask in its place, with the same reason, so
 * a missing figure is never unexplained. It wraps nowhere: the figure is what
 * they are about to act on.
 */
export function TaskAmount({ task }: { task: WorkflowTask }) {
  const { t } = useTranslation("directions-home");
  const paying = task.expectedPayment;
  const currency = task.currencyCode ?? paying?.currencyCode;
  const wholeValue = shown(task.amount);
  const whole = wholeValue === null ? null : formatMoney(wholeValue, currency);
  let label = t("needs.amount.orderValue");
  let field = task.amount;
  let figure = whole;
  if (task.kind === "RAISE_SPR" || task.kind === "APPROVE_SPR") {
    label = t("needs.amount.spr");
  } else if (paying) {
    label = t("needs.amount.due");
    field = paying.amount;
    const partValue = shown(paying.amount);
    const part =
      partValue === null ? null : formatMoney(partValue, paying.currencyCode);
    const same =
      partValue !== null &&
      wholeValue !== null &&
      compareDecimal(partValue, wholeValue) === 0;
    figure =
      part === null || whole === null || same
        ? part
        : t("needs.amount.of", { part, whole });
  }
  if (field === undefined) return null;
  return (
    <span className="fs-14 numeral whitespace-nowrap text-muted-foreground">
      <span className="fs-12">{label}</span>{" "}
      {figure ?? <Amount field={field} currency={currency ?? "USD"} />}
    </span>
  );
}
