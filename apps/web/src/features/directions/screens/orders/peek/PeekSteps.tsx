import { NoJourney } from "../NoJourney";
import { isInFlowHere, isUntracked, type OrderRow } from "../orderRow";
import { RunningSteps } from "./RunningSteps";
import { TrackedSteps } from "./TrackedSteps";

/**
 * Where an order is in its nine steps. The tracker knows a sample and the
 * workflow knows an order entered here. A draft, a void order and one that no
 * team has are in neither, so nothing is asked for them: they say why.
 */
export function PeekSteps({ row }: { row: OrderRow }) {
  if (isInFlowHere(row)) return <RunningSteps row={row} />;
  if (isUntracked(row)) return <NoJourney row={row} />;
  return <TrackedSteps row={row} />;
}
