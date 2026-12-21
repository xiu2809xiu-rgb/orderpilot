import type { SparkSource } from "@orderpilot/shared";
import { ExternalLink } from "lucide-react";
import { useId } from "react";
import { SparkLink } from "./SparkLink";
import { useTranslation } from "react-i18next";
import { badgeVariants } from "@/components/kit/Badge";
import { cn } from "@/lib/utils";
import { sourceLink } from "./sparkWords";
import { SparkPageButton } from "./SparkPageButton";
import { useUploadEntry } from "@/app/shell/demoParts";

// A chip holds a file name as people write it, long and with no spaces, so it
// wraps inside the panel instead of running past its edge (#586).
const CHIP = cn(
  badgeVariants({ variant: "outline", size: "lg" }),
  "h-auto min-h-7 max-w-full justify-start py-0.5 text-left whitespace-normal [overflow-wrap:anywhere]",
);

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
  // A document opens the upload page, which is a demo part for a role that may upload.
  const documentsOpen = useUploadEntry();
  return (
    <div className="flex flex-col gap-1.5">
      <p className="fs-12 font-medium text-muted-foreground">
        {t("answer.sources")}
      </p>
      <ul className="flex flex-wrap gap-2">
        {sources.map((source) => {
          const to = sourceLink(source, documentsOpen);
          return (
            <li
              key={`${source.kind}:${source.id}:${String(source.page ?? "")}`}
              className="flex max-w-full min-w-0 flex-col gap-1.5"
            >
              {to === null ? (
                <span className={CHIP}>{source.label}</span>
              ) : (
                <SparkLink
                  to={to}
                  // Named by the words it shows, as WCAG asks; where it goes is its description.
                  aria-describedby={`${group}-${source.kind}-${source.id}-${String(source.page ?? "none")}`}
                  className={cn(
                    CHIP,
                    "gap-1.5 hover:border-ring pointer-coarse:min-h-11",
                  )}
                >
                  {source.label}
                  <ExternalLink aria-hidden="true" />
                  <span
                    id={`${group}-${source.kind}-${source.id}-${String(source.page ?? "none")}`}
                    hidden
                  >
                    {source.kind === "document"
                      ? t(
                          source.page === undefined
                            ? "answer.openDocumentNoPage"
                            : "answer.openDocument",
                          { name: source.label, page: source.page },
                        )
                      : t(
                          source.kind === "order"
                            ? "answer.openOrder"
                            : "answer.openItem",
                          { no: source.id },
                        )}
                  </span>
                </SparkLink>
              )}
              {source.kind === "document" ? (
                <SparkPageButton
                  documentId={source.id}
                  page={source.page}
                  label={source.label}
                  openTo={to}
                />
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
