import { ApiError } from "@/lib/api/errors";
import { useOrdersOne } from "@/lib/api/generated/endpoints/orders/orders";
import { useTrackerList } from "@/lib/api/generated/endpoints/tracker/tracker";
import { isForbidden } from "@/lib/query-status";
import { useFirstWait } from "@/lib/useFirstWait";
import { isInFlowHere, isUntracked } from "../orders/orderRow";
import { toldToTheEnd } from "./newestAct";
import { untracked } from "./untracked";
import { useOrderAction } from "./useOrderAction";
import { useOrderFlow } from "./useOrderFlow";
import { useOrderJourney } from "./useOrderJourney";
import { waitsForRevisedPo } from "./waitsForRevisedPo";

const isMissing = (error: unknown) =>
  error instanceof ApiError && error.code === "NOT_FOUND";

/**
 * What an order's page asks the server for before it is drawn, and its one wait
 * for the answers. Its tabs ask for the rest when they are opened.
 */
export function useOrderRead(orderNo: string) {
  const detail = useOrdersOne(orderNo);
  // The tracker knows only the demo orders, so an order entered here is not
  // asked of it, and the order's own facts and lines are the page. Area 2's
  // flow also knows one that a team holds. Until the order has answered,
  // nothing is asked either.
  const found = detail.data?.data;
  const asksTracker = !detail.isPending && !(found && isUntracked(found));
  const asksFlow = asksTracker || (found !== undefined && isInFlowHere(found));
  const { timeline, steps, order, journey, coming } = useOrderJourney(
    asksTracker ? orderNo : null,
  );
  const unconfirmed = useTrackerList({
    documentToConfirm: "true",
    search: orderNo,
    pageSize: 5,
  });
  const flow = useOrderFlow(orderNo, asksFlow);
  const record = flow.data?.data;
  const action = useOrderAction(orderNo);

  // The tracker is where the journey, checks and events come from. An order it
  // does not know (a draft entered here) or a role it refuses still has its
  // facts and lines from the Orders API, so neither empties the page.
  const trackerRefused = isForbidden(timeline.error);
  const trackerFailed =
    timeline.isError && !trackerRefused && !isMissing(timeline.error);
  // An order the Orders API cannot read has no facts, lines or value: a page of
  // dashes would pass for an order with nothing on it, so it says it failed.
  const detailFailed = detail.isError && !isMissing(detail.error);
  const events = order ?? (found ? untracked(found) : null);
  const unread = trackerFailed || detailFailed || !events;

  // The steps, the latest act and the person's own task stand above the rest,
  // which they would push down if they came after it. So the page waits for
  // them too, once, but never for one that has failed or may not be read. An
  // order that could not be read says so at once, and that ends no wait: the
  // next try has the same things to bring.
  const lacksOrder = (asksTracker && timeline.isPending) || detail.isPending;
  const settling = useFirstWait(
    unread || lacksOrder || coming || flow.isLoading || action.coming,
  );

  return {
    waiting: lacksOrder || (settling && !unread),
    /** The order as the Orders API gives it. */
    found,
    /** The order as the tracker gives it. */
    order,
    /** The tracker's order, or the order's own facts in that shape. */
    events: unread ? null : events,
    refused: isForbidden(detail.error),
    /** Why there is nothing to show, once `waiting` is over and `events` is null. */
    error: detailFailed ? detail.error : (timeline.error ?? detail.error),
    /** Asks again for all of it that failed: what the next try brings is waited for too. */
    askAgain: () => {
      for (const part of [detail, timeline, steps, flow, unconfirmed]) {
        if (part.isError) void part.refetch();
      }
      action.askAgain();
    },
    journey,
    trackerRefused,
    action,
    acts: record && !asksTracker ? toldToTheEnd(record) : record?.timeline,
    waitsForPo: waitsForRevisedPo(record),
    inWorkflow: asksFlow,
    toConfirm:
      unconfirmed.data?.data.some((row) => row.orderNo === orderNo) ?? false,
  };
}
