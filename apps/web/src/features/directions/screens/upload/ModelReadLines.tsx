import { ChevronDown } from "lucide-react";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/kit/Badge";
import type { DocumentsFields200Data } from "@/lib/api/generated/model";
import { cn } from "@/lib/utils";

type ModelRead = NonNullable<DocumentsFields200Data["modelRead"]>;
export type ModelLine = ModelRead["lines"][number];

const LEGIBILITY_VARIANT = {
  clear: "success",
  faint: "warning",
  unsure: "destructive",
} as const;

/**
 * "Text the AI read": every line the model returned, with how legible it said
 * the line was, collapsed until a person opens it. Choosing a line lights its
 * box on the picture. The list is the way for a keyboard: the boxes on the
 * picture are out of the tab order. The words are shown for reading and
 * checking only, and are never edited here (ADR 0085).
 */
export function ModelReadLines({
  lines,
  chosen,
  onChoose,
}: {
  lines: readonly ModelLine[];
  chosen: string | null;
  onChoose: (line: ModelLine) => void;
}) {
  const { t } = useTranslation("directions-intake");
  const [open, setOpen] = useState(false);
  const regionId = useId();
  return (
    <section
      aria-label={t("modelRead.lines.label")}
      data-slot="model-read-lines"
      className="dx-card flex flex-col"
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={regionId}
        onClick={() => {
          setOpen(!open);
        }}
        className="fs-14 flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11"
      >
        <span>{t("modelRead.lines.title", { count: lines.length })}</span>
        <ChevronDown
          aria-hidden="true"
          className={cn("size-4 transition-transform", open && "rotate-180")}
        />
      </button>
      <div id={regionId} hidden={!open}>
        {lines.length === 0 ? (
          <p className="fs-14 px-3 py-2.5 text-muted-foreground">
            {t("modelRead.lines.none")}
          </p>
        ) : (
          <ul className="flex flex-col">
            {lines.map((line) => (
              <li
                key={line.segmentId}
                className="border-t border-border first:border-t-0"
              >
                <button
                  type="button"
                  aria-pressed={chosen === line.segmentId}
                  onClick={() => {
                    onChoose(line);
                  }}
                  className={cn(
                    "flex w-full items-start justify-between gap-3 px-3 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11",
                    chosen === line.segmentId &&
                      "bg-accent shadow-[inset_3px_0_0_0_var(--ring)]",
                  )}
                >
                  <span className="fs-14 min-w-0 break-words text-foreground">
                    {line.text}
                  </span>
                  <Badge variant={LEGIBILITY_VARIANT[line.legibility]}>
                    {t(`modelRead.legibility.${line.legibility}`)}
                  </Badge>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
