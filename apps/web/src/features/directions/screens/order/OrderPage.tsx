import type { SalesOrderDetail } from "@orderpilot/shared";
import { useTranslation } from "react-i18next";
import { ErrorPanel, PermissionDenied } from "@/components/common";
import { ApiError } from "@/lib/api/errors";
import { OrderAction } from "./OrderAction";
import { OrderBack } from "./OrderBack";
import { OrderFacts } from "./OrderFacts";
import { OrderHeader } from "./OrderHeader";
import { OrderJourneySection } from "./OrderJourneySection";
import { OrderNotFound } from "./OrderNotFound";
import { orderTone } from "./orderTone";
import { statusSentence } from "./statusSentence";
import { OrderSkeleton } from "./OrderSkeleton";
import { OrderStatus } from "./OrderStatus";
import { OrderTabs } from "./OrderTabs";
import { stageFactsOf } from "./stageFacts";
import { SubmittedNotice } from "./SubmittedNotice";
import { ALL_DONE, isInFlowHere, isTypedHere } from "../orders/orderRow";
import { useOrderRead } from "./useOrderRead";
import "../orders/orders.css";
import "./order.css";

/**
 * One order. The first screen answers who has it (its stage and the team
 * that holds it), why when the data gives a reason (a shortage, or a failed
 * check), and the latest act a person made, with the person's own task as
 * the one primary button; then the facts, the journey as one row of nine
 * steps, and the tabs Lines (open first), Documents, Checks, Activity and
 * Versions.
 * The tracker gives the events and the checks; the Orders API gives the
 * lines and the masked prices; the workflow's record gives the latest act
 * and the documents.
 */
export function OrderPage({
  orderNo,
  isElsewhere,
}: {
  orderNo: string;
  /**
   * Whether an order has another page, which is about to take this one's place.
   * This one then says nothing about it and goes on waiting. It asks that of
   * the order it holds itself: the page around it can be told of the order a
   * moment later (`onThePage`), and until then this one would show it.
   */
  isElsewhere?: (order: SalesOrderDetail) => boolean;
}) {
  const { t } = useTranslation("directions-orders");
  const { t: tc } = useTranslation("common");
  const read = useOrderRead(orderNo);
  const { found, events, action, journey } = read;

  if (read.waiting || (found && isElsewhere?.(found))) return <OrderSkeleton />;
  const back = <OrderBack />;
  if (read.refused) {
    return (
      <div className="dx-sheet">
        {back}
        <PermissionDenied />
      </div>
    );
  }
  if (!events) {
    if (read.error instanceof ApiError && read.error.code === "NOT_FOUND") {
      return <OrderNotFound orderNo={orderNo} />;
    }
    return (
      <div className="dx-sheet">
        {back}
        <ErrorPanel error={read.error} onRetry={read.askAgain} />
      </div>
    );
  }
  const customer = found?.customerName ?? events.customerName;
  const typedHere = found !== undefined && isTypedHere(found);
  // Entered here and submitted, held by a team or not: it has no PO file and
  // no checks, whoever holds it.
  const enteredHere = typedHere || (found !== undefined && isInFlowHere(found));
  const { stageLabel, heldAt } = stageFactsOf({
    t,
    tc,
    order: read.order,
    found,
  });
  const late = events.overdue.overdue;
  const step = journey?.current ?? null;
  // A finished order has nothing left to hold it: a check that once failed,
  // or a shortage once named, no longer says anything about an order with
  // every step done.
  const sentence =
    step === ALL_DONE
      ? ""
      : statusSentence(t, {
          detail: found ?? null,
          checks: events.checks,
          asStock: typedHere,
          waitsForPo: read.waitsForPo,
          stageLabel,
        });
  const tone = orderTone(late, sentence !== "");

  return (
    <div className="dx-sheet dx-page od-order">
      <OrderHeader
        orderNo={orderNo}
        customerName={customer}
        customerNo={events.customerNo}
        detail={found}
        actions={
          <OrderAction
            task={action.task}
            orderNo={orderNo}
            waitsForPo={read.waitsForPo}
            isKnown={action.isKnown}
          />
        }
      />
      {found ? <SubmittedNotice detail={found} /> : null}
      <div className="od-top-row">
        <OrderStatus
          orderNo={orderNo}
          sentence={sentence}
          overdue={events.overdue}
          timeline={read.acts}
          stageLabel={stageLabel}
          heldAt={heldAt}
          step={step}
        />
        <OrderFacts order={events} detail={found} />
      </div>
      <div className="dx-grid dx-page">
        <OrderJourneySection
          journey={journey}
          refused={read.trackerRefused}
          entry={found ?? null}
          tone={tone}
        />
        <section
          aria-label={t("order.details.title")}
          className="dx-card dx-card-work od-details"
        >
          <OrderTabs
            orderNo={orderNo}
            detail={found}
            timeline={events}
            toConfirm={read.toConfirm}
            inWorkflow={read.inWorkflow}
            typedHere={enteredHere}
          />
        </section>
      </div>
    </div>
  );
}
