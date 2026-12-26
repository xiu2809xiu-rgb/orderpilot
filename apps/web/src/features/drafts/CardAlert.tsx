import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { CardProblem } from "./CardProblem";
import { needsReload, type Problem } from "./problems";

/** A card's own refusal, with the one button that helps. */
export function CardAlert({
  problem,
  loading,
  onLoad,
  onRetrySend,
}: {
  problem: Problem & { loadFailed?: boolean };
  loading: boolean;
  onLoad: () => void;
  /** Null where sending again is not offered to this person. */
  onRetrySend: (() => void) | null;
}) {
  const { t } = useTranslation("drafts");
  const retry =
    problem.action === "send" &&
    (problem.kind === "inbox" || problem.kind === "limited")
      ? onRetrySend
      : null;
  const reload = needsReload(problem.kind);
  const words = t(`problem.${problem.action}.${problem.kind}`);
  return (
    <CardProblem
      text={problem.loadFailed ? `${words} ${t("problem.loadFailed")}` : words}
      traceId={problem.traceId}
    >
      {reload ? (
        <Button
          type="button"
          variant="outline"
          className="max-sm:min-h-11"
          aria-busy={loading}
          onClick={onLoad}
        >
          {t("actions.load")}
        </Button>
      ) : null}
      {retry ? (
        <Button
          type="button"
          variant="outline"
          className="max-sm:min-h-11"
          onClick={retry}
        >
          {t("actions.retry")}
        </Button>
      ) : null}
    </CardProblem>
  );
}
