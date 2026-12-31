import type { OrderFlow, OrderStep, Role } from "@orderpilot/shared";
import { ALL_DONE } from "../orders/orderRow";
import type { DoneBy } from "./journeyModel";
import {
  PAYMENT_STEP,
  POSITION_OF_STEP,
  isOnCredit,
  stepBegan,
} from "./stepBegan";

/**
 * The workflow has one step for the shipping papers, and three teams have it in
 * turn. In the journey each of the three is a step of its own: the warehouse
 * hands the goods to the forwarder, Support tells the customer, and Logistics
 * follows the air waybill and the permit.
 */
const POSITION_OF_PAPERS: Partial<Record<Role, number>> = {
  WAREHOUSE: 7,
  SUPPORT: 8,
  LOGISTICS: 9,
};

type PlacedStep = Pick<OrderStep, "key" | "state" | "ownerRole">;

function positionOf({ key, ownerRole }: PlacedStep): number | null {
  const position =
    key === "shipping-documents"
      ? POSITION_OF_PAPERS[ownerRole]
      : POSITION_OF_STEP.get(key);
  return position ?? null;
}

/** Asked where no step is waited for. On credit terms the money may still be to come then. */
const isOver = ({ key, state }: PlacedStep): boolean =>
  state !== "upcoming" || key === PAYMENT_STEP;

/**
 * Which of the journey's nine steps an order is at, read from the workflow's
 * record: 1 to 9, 10 when nothing is left to do, or null for a step this page
 * does not know, which the caller says nothing about rather than guess.
 */
export function positionInRecord(steps: readonly PlacedStep[]): number | null {
  const current = steps.find((step) => step.state === "current");
  if (current) return positionOf(current);
  return steps.length > 0 && steps.every(isOver) ? ALL_DONE : null;
}

/**
 * When an order came to the step it is at. Support and Logistics have the
 * shipping papers after the warehouse, and none of the three finishes a step
 * before the last of them. So for those two the wait starts with their own
 * task in the timeline, and not with the invoice.
 */
export function waitingInRecord(
  flow: Pick<OrderFlow, "steps" | "timeline" | "payment">,
  position: number | null,
): Date | undefined {
  if (
    position === POSITION_OF_PAPERS.SUPPORT ||
    position === POSITION_OF_PAPERS.LOGISTICS
  ) {
    const task = flow.timeline.find(({ kind }) => kind === "task.created");
    if (task) return new Date(task.at);
  }
  return stepBegan(flow.steps, position, isOnCredit(flow));
}

/** The steps still to come. The payment on credit terms is one even after the goods have gone. */
export function openInRecord(
  steps: readonly PlacedStep[],
): ReadonlySet<number> {
  return new Set(
    steps
      .filter(({ state }) => state === "upcoming")
      .flatMap((step) => positionOf(step) ?? []),
  );
}

/**
 * Who finished each of the nine steps, and when. The record's steps say when
 * and its timeline says who, so the two are put together by their moment. Of
 * two steps that are one in the journey, the later one finished it. A step
 * whose moment nobody stands beside is left out, and says only that it is done.
 */
export function finishedInRecord({
  steps,
  timeline,
}: Pick<OrderFlow, "steps" | "timeline">): ReadonlyMap<number, DoneBy> {
  const finished = new Map<number, DoneBy>();
  for (const step of steps) {
    const position = positionOf(step);
    if (position === null || step.state !== "done") continue;
    const act = timeline.find(
      ({ at, kind }) =>
        at === step.completedAt &&
        kind !== "task.created" &&
        kind !== "reminder.sent",
    );
    if (!act) continue;
    const at = new Date(act.at);
    const seen = finished.get(position);
    if (!seen || at >= seen.at) {
      finished.set(position, { actor: act.actor.name, at });
    }
  }
  return finished;
}
