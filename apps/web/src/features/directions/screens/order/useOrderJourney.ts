import { useMemo } from "react";
import { todayInSingapore } from "@/lib/format";
import {
  useTrackerFlow,
  useTrackerTimeline,
} from "@/lib/api/generated/endpoints/tracker/tracker";
import { STEP_TIMES } from "../../data/index";
import { stepOfStatus } from "../orders/orderRow";
import { buildJourney } from "./journeyModel";
import { isOnCredit, stepBegan } from "./stepBegan";
import { useOrderFlow } from "./useOrderFlow";

/**
 * An order's timeline from the tracker, the flow that says which step its
 * status is, and the journey worked out from both and the measured step
 * times. Nothing is read twice: the Orders list asks for the same flow, so
 * TanStack Query answers it from memory.
 *
 * How long the order has waited at its step comes from the workflow's record,
 * which the order's page reads anyway: the tracker's sample timeline stamps
 * its newest event with today, so it cannot say. Only a finished step that
 * lies before the tracker's step counts (`stepBegan`): an act that finishes
 * the step the order is at, or a later one, must not restart the wait. While that record is on its
 * way no wait is said, so the line never shows one figure and then another.
 * A role that may not read the record, or an order it does not know, keeps
 * the tracker's time. `settling` is true while that record is on its way: the
 * steps are known and what they say of people and days is not. `coming` is
 * true while the steps themselves (`steps`) are, until the first answer or
 * failure.
 */
export function useOrderJourney(orderNo: string | null) {
  const timeline = useTrackerTimeline(orderNo ?? "", {
    query: { enabled: orderNo !== null },
  });
  const flow = useTrackerFlow();
  const record = useOrderFlow(orderNo ?? "", orderNo !== null);
  const order = timeline.data?.data;
  const recordSteps = record.data?.data.steps;
  const onCredit = isOnCredit(record.data?.data);
  const recordLoading = record.isLoading;
  const journey = useMemo(() => {
    if (!order || !flow.data) return null;
    const current = stepOfStatus(flow.data.data, order.status.code);
    return buildJourney({
      current,
      events: order.steps,
      stepTimes: STEP_TIMES.sales,
      today: todayInSingapore(),
      since: recordLoading ? null : stepBegan(recordSteps, current, onCredit),
    });
  }, [order, flow.data, recordSteps, recordLoading, onCredit]);
  const coming =
    order !== undefined && flow.isPending && flow.failureCount === 0;
  return {
    timeline,
    steps: flow,
    order,
    journey,
    settling: recordLoading,
    coming,
  };
}
