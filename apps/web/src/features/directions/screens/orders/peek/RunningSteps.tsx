import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { ErrorPanel } from "@/components/common";
import { ApiError } from "@/lib/api/errors";
import { formatDay, todayInSingapore } from "@/lib/format";
import { STEP_TIMES } from "../../../data/index";
import { stepsHref } from "../../home/homeLinks";
import { buildJourney } from "../../order/journeyModel";
import {
  finishedInRecord,
  openInRecord,
  positionInRecord,
  waitingInRecord,
} from "../../order/recordPosition";
import { useOrderFlow } from "../../order/useOrderFlow";
import { NoJourney } from "../NoJourney";
import type { OrderRow } from "../orderRow";
import { StepLine } from "./StepLine";
import { StepLineSkeleton } from "./StepLineSkeleton";

/**
 * The steps of an order entered here that a team has. The tracker follows only
 * the sample orders, so the workflow's own record says where this one is, and
 * who finished a step and when. The release and the message to the customer are
 * no steps of the record, so those two only say that they are done. An order
 * that was cancelled has no line, because it is at no step: it says when and why.
 */
export function RunningSteps({ row }: { row: OrderRow }) {
  const { t } = useTranslation("directions-orders");
  const record = useOrderFlow(row.orderNo, true);
  const flow = record.data?.data;
  const journey = useMemo(() => {
    if (!flow) return null;
    const current = positionInRecord(flow.steps);
    return buildJourney({
      current,
      events: [],
      finished: finishedInRecord(flow),
      open: openInRecord(flow.steps),
      stepTimes: STEP_TIMES.sales,
      today: todayInSingapore(),
      since: waitingInRecord(flow, current),
    });
  }, [flow]);
  if (flow?.cancelled) {
    return (
      <div className="pk-steps">
        <p className="fs-16 font-semibold">
          {t("peek.cancelled", { date: formatDay(flow.cancelled.at) })}
        </p>
        <p className="fs-14 mt-1 break-words text-muted-foreground">
          {flow.cancelled.reason}
        </p>
        <Link
          to={stepsHref(row.orderNo)}
          className="fs-14 mt-2 inline-flex min-h-6 items-center rounded-sm text-primary underline underline-offset-4 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none pointer-coarse:min-h-11"
        >
          {t("peek.seeSteps")}
        </Link>
      </div>
    );
  }
  if (journey) return <StepLine journey={journey} />;
  if (record.isLoading) return <StepLineSkeleton />;
  const { error } = record;
  // A role that may not read the record, or an order it does not know, is told so and not shown a fault.
  const silent =
    error === null ||
    (error instanceof ApiError &&
      (error.code === "FORBIDDEN" || error.code === "NOT_FOUND"));
  if (silent) return <NoJourney row={row} />;
  return (
    <ErrorPanel
      error={error}
      onRetry={() => {
        void record.refetch();
      }}
    />
  );
}
