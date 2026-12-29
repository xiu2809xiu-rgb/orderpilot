import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { hasPermission, useSessionStore } from "@/stores/session";
import { stepsHref } from "../home/homeLinks";
import { isInFlowHere, isTypedHere, type EntryFacts } from "./orderRow";

/** The sentence for an order that no team has: each kind says why it has no steps. */
function noJourneyKey(row: EntryFacts) {
  if (row.captureState === "draft") return "peek.noJourneyDraft";
  if (row.captureState === "void") return "peek.noJourneyVoid";
  return isTypedHere(row) ? "peek.noJourneyTypedHere" : "peek.noJourney";
}

/**
 * What the page and the peek say in place of a journey. An order entered here
 * that a team holds has its steps on area 2's steps page, because the tracker
 * follows only the demo orders for now, so it links there for a role that may
 * read the workflow. The other orders keep their own sentence.
 */
export function NoJourney({
  row,
  refused = false,
}: {
  row: EntryFacts & { orderNo: string };
  /** The role may not read the tracker, which holds the journey. */
  refused?: boolean;
}) {
  const { t } = useTranslation("directions-orders");
  const mayRead = useSessionStore((state) =>
    hasPermission(state.session, "workflows.read"),
  );
  if (isInFlowHere(row)) {
    return (
      <p className="fs-14 max-w-prose text-muted-foreground">
        {t("peek.noJourneyInFlow")}{" "}
        {mayRead ? (
          // Underlined, because it stands in a sentence: its colour alone
          // does not tell it from the words around it (WCAG 1.4.1).
          <Link
            to={stepsHref(row.orderNo)}
            className="rounded-sm text-primary underline underline-offset-4 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center"
          >
            {t("peek.seeSteps")}
          </Link>
        ) : null}
      </p>
    );
  }
  if (refused) {
    return (
      <p className="fs-14 max-w-prose text-muted-foreground">
        {t("order.trackerRefused")}
      </p>
    );
  }
  return (
    <p className="fs-14 max-w-prose text-muted-foreground">
      {t(noJourneyKey(row))}
    </p>
  );
}
