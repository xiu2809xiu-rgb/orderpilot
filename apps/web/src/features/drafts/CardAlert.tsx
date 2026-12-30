import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { CardProblem } from "./CardProblem";
import { needsRead, type Problem } from "./problems";

/** A card's own refusal, with the one button that helps. */
export function CardAlert({
  problem,
  editing,
  loading,
  onLoad,
  onRetrySend,
}: {
  problem: Problem & { loadFailed?: boolean };
  /** The typed text is still on the screen. */
  editing: boolean;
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
  const reload = needsRead(problem);
  const said = () => {
    if (problem.unread) {
      const ended = t(`problem.unread.${problem.kind}`);
      return editing ? `${ended} ${t("problem.typed")}` : ended;
    }
    // The editor's words speak of typed text, which is gone once it closed.
    if (problem.action === "save" && !editing && reload) {
      return t(`problem.left.${problem.kind}`);
    }
    return t(`problem.${problem.action}.${problem.kind}`);
  };
  const words = said();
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
