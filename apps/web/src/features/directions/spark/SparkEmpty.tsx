import { ArrowUpRight, ClipboardList, Hourglass, Package } from "lucide-react";
import { useTranslation } from "react-i18next";
import { BlurFade } from "@/components/kit/BlurFade";
import { suggestionsFor, type SuggestionId } from "./suggestions";

interface SparkEmptyProps {
  /** Whether the role may read orders: every question Spark can be asked needs it. */
  canReadOrders: boolean;
  onAsk: (question: string) => void;
}

const ICONS = {
  stock: Package,
  waiting: Hourglass,
  open: ClipboardList,
} as const;

/**
 * What the panel shows before the first question: what Spark is for, and the
 * questions it can answer here. Each suggestion is a real button that asks the
 * question, so the first answer is one press away.
 */
export function SparkEmpty({ canReadOrders, onAsk }: SparkEmptyProps) {
  const { t } = useTranslation("directions-spark");
  const suggestions: readonly SuggestionId[] = suggestionsFor(canReadOrders);
  return (
    <BlurFade className="flex flex-col gap-4 px-5 pb-4">
      <div className="flex flex-col gap-2">
        <h3 className="fs-16 font-semibold text-foreground">
          {t("empty.title")}
        </h3>
        <p className="fs-14 max-w-[34ch] text-muted-foreground">
          {t("empty.intro")}
        </p>
      </div>
      {suggestions.length === 0 ? null : (
        <div
          role="group"
          aria-label={t("empty.suggestions")}
          className="flex flex-col gap-2 text-left"
        >
          {suggestions.map((id) => {
            const Icon = ICONS[id];
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  onAsk(t(`empty.${id}`));
                }}
                className="spark-suggestion group fs-14 flex min-h-11 items-center gap-3 border border-border bg-card px-3 py-2.5 text-left text-foreground outline-none transition-colors hover:border-ring focus-visible:ring-2 focus-visible:ring-ring"
                style={{ borderRadius: "var(--radius-card)" }}
              >
                <Icon
                  aria-hidden="true"
                  className="size-4 shrink-0 text-ring"
                />
                <span className="min-w-0 flex-1">{t(`empty.${id}`)}</span>
                <ArrowUpRight
                  aria-hidden="true"
                  className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                />
              </button>
            );
          })}
        </div>
      )}
    </BlurFade>
  );
}
