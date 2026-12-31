import { ArrowRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useUploadEntry } from "@/app/shell/demoParts";
import { useSessionStore } from "@/stores/session";
import { suggestionsFor } from "./suggestions";

/**
 * What the panel shows before the first question: what Spark is for, in one
 * line, and the questions it can answer here. Each is a real button that asks
 * the question, so the first answer is one press away.
 */
export function SparkEmpty({ onAsk }: { onAsk: (question: string) => void }) {
  const { t } = useTranslation("directions-spark");
  const session = useSessionStore((state) => state.session);
  const suggestions = suggestionsFor(session, useUploadEntry());
  return (
    <div className="flex flex-col gap-3">
      <h3 className="fs-20 font-semibold text-foreground">
        {t("empty.title")}
      </h3>
      {suggestions.length === 0 ? null : (
        <div role="group" aria-label={t("empty.suggestions")}>
          {suggestions.map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                onAsk(t(`empty.${id}`));
              }}
              className="group fs-14 flex min-h-11 w-full items-center justify-between gap-3 border-t border-border py-2 text-left font-medium text-foreground outline-none transition-colors hover:text-accent-foreground focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-ring"
            >
              {t(`empty.${id}`)}
              <ArrowRight
                aria-hidden="true"
                className="size-4 shrink-0 text-muted-foreground transition-[color,translate] group-hover:translate-x-0.5 group-hover:text-accent-foreground"
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
