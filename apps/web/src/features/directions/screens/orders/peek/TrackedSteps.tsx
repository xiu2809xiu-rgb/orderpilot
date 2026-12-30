import { useMemo } from "react";
import { ErrorPanel } from "@/components/common";
import { ApiError } from "@/lib/api/errors";
import { todayInSingapore } from "@/lib/format";
import { STEP_TIMES } from "../../../data/index";
import { buildJourney } from "../../order/journeyModel";
import { useOrderJourney } from "../../order/useOrderJourney";
import { NoJourney } from "../NoJourney";
import type { OrderRow } from "../orderRow";
import { StepLine } from "./StepLine";
import { StepLineSkeleton } from "./StepLineSkeleton";

/**
 * The steps of an order the tracker follows. The list already knows which step
 * the order is at, so the line is drawn at once and only the words of each step
 * wait for the order's own timeline.
 */
export function TrackedSteps({ row }: { row: OrderRow }) {
  const { timeline, journey, settling } = useOrderJourney(row.orderNo);
  const { step } = row;
  const known = useMemo(
    () =>
      buildJourney({
        current: step,
        events: [],
        stepTimes: STEP_TIMES.sales,
        today: todayInSingapore(),
        since: null,
      }),
    [step],
  );
  const late = row.overdue?.overdue === true;
  if (journey) {
    return <StepLine journey={journey} late={late} settling={settling} />;
  }
  if (timeline.isError) {
    const { error } = timeline;
    if (error instanceof ApiError && error.code === "FORBIDDEN") {
      return <NoJourney row={row} refused />;
    }
    if (error instanceof ApiError && error.code === "NOT_FOUND") {
      return <NoJourney row={row} />;
    }
    return (
      <ErrorPanel
        error={error}
        onRetry={() => {
          void timeline.refetch();
        }}
      />
    );
  }
  return known ? (
    <StepLine journey={known} late={late} settling />
  ) : (
    <StepLineSkeleton />
  );
}
