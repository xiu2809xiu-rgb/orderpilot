import type { SparkSource } from "@orderpilot/shared";
import { ExternalLink } from "lucide-react";
import { useId } from "react";
import { SparkLink } from "./SparkLink";
import { useTranslation } from "react-i18next";
import { badgeVariants } from "@/components/kit/Badge";
import { cn } from "@/lib/utils";
import { sourceLink } from "./sparkWords";

const CHIP = cn(badgeVariants({ variant: "outline", size: "lg" }), "min-h-7");

/**
 * What the tools looked at, as chips. An order or an item opens its own page
 * in the app; a kind that has no page is a label and not a link. The chips
 * come from the server's record of the tools' results, never from Spark's
 * words, so nothing the model writes can add a link.
 */
export function SparkSources({ sources }: { sources: readonly SparkSource[] }) {
  const { t } = useTranslation("directions-spark");
  // Each answer in a thread holds its own chips, so an id needs more than the source's id.
  const group = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <p className="fs-12 font-medium text-muted-foreground">
        {t("answer.sources")}
      </p>
      <ul className="flex flex-wrap gap-2">
        {sources.map((source) => {
          const to = sourceLink(source);
          return (
            <li key={`${source.kind}:${source.id}`}>
              {to === null ? (
                <span className={CHIP}>{source.label}</span>
              ) : (
                <SparkLink
                  to={to}
                  // Named by the words it shows, as WCAG asks; where it goes is its description.
                  aria-describedby={`${group}-${source.kind}-${source.id}`}
                  className={cn(
                    CHIP,
                    "gap-1.5 hover:border-ring pointer-coarse:min-h-11",
                  )}
                >
                  {source.label}
                  <ExternalLink aria-hidden="true" />
                  <span id={`${group}-${source.kind}-${source.id}`} hidden>
                    {t(
                      source.kind === "order"
                        ? "answer.openOrder"
                        : "answer.openItem",
                      { no: source.id },
                    )}
                  </span>
                </SparkLink>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
