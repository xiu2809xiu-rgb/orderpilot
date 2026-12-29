import type { ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { StandIn } from "./StandIn";

/**
 * What the head of a page is still waiting for. `total`: how many records its
 * list holds. `samples`: the same, and the samples beside them. `record`: the
 * words about the one record the page shows.
 */
export type HeadWait = "total" | "samples" | "record";

/**
 * The grey blocks beside a title while its numbers are on their way. The
 * badges wait with them, known or not: a badge that was there first would be
 * pushed along by the count.
 */
export function HeadBlocks({
  waiting,
  badges,
}: {
  waiting: HeadWait;
  /** The badges as they will be, or something as large. */
  badges?: ReactNode;
}) {
  return (
    <>
      {waiting === "record" ? null : (
        <Skeleton still aria-hidden="true" className="h-5 w-5" />
      )}
      {waiting === "samples" ? (
        <Skeleton still aria-hidden="true" className="h-5 w-18" />
      ) : null}
      {badges ? (
        <StandIn className="rounded-(--radius-pill)">{badges}</StandIn>
      ) : null}
    </>
  );
}
