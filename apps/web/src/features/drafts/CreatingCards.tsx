import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { CardProblem } from "./CardProblem";
import { createProblemOf } from "./problems";
import type { Choice, useCreateDraft } from "./useCreateDraft";

type Attempt = ReturnType<typeof useCreateDraft>["attempts"][number];

/** A message on its way, or why it did not come: a card at the top of the list. */
export function CreatingCards({
  attempts,
  onStart,
  onDismiss,
}: {
  attempts: readonly Attempt[];
  onStart: (choice: Choice) => void;
  /** Takes the failed card away. */
  onDismiss: (id: number) => void;
}) {
  const { t } = useTranslation("drafts");
  const card = "space-y-s2 rounded-[var(--radius-control)] border p-s2";
  return attempts.map(({ id, status, choice, error }) => {
    if (!choice || (status !== "pending" && status !== "error")) return null;
    const title = (
      <h3 className="fs-14 font-semibold">{t(`kind.${choice.kind}`)}</h3>
    );
    if (status === "pending") {
      return (
        <div key={id} className={card}>
          {title}
          <p role="status" className="fs-14">
            {t(`writing.${choice.mode}`)}
          </p>
          <Skeleton className="h-16" aria-hidden="true" />
          <p className="fs-14 text-muted-foreground">{t("writing.hint")}</p>
        </div>
      );
    }
    const problem = createProblemOf(choice.mode, error);
    const button = (words: string, run: () => void) => (
      <Button
        type="button"
        variant="outline"
        className="max-sm:min-h-11"
        onClick={() => {
          onDismiss(id);
          run();
        }}
      >
        {words}
      </Button>
    );
    return (
      <div key={id} className={card}>
        {title}
        <CardProblem
          text={t(`problem.create.${problem.kind}`)}
          traceId={problem.traceId}
        >
          {problem.retry
            ? button(t("actions.retry"), () => {
                onStart(choice);
              })
            : null}
          {problem.write
            ? button(t("actions.write"), () => {
                onStart({ kind: choice.kind, mode: "blank" });
              })
            : null}
          {button(t("actions.dismiss"), () => undefined)}
        </CardProblem>
      </div>
    );
  });
}
