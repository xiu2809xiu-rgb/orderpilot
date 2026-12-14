import { confidenceBand } from "@orderpilot/shared";
import { Sparkles } from "lucide-react";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/kit/Badge";
import { cn } from "@/lib/utils";
import {
  bringIntoView,
  lineOf,
  lowering,
  nameKey,
  rowId,
  type FoundField,
} from "./foundFields";
import type { Selection } from "./useFieldSelection";

/**
 * One field the reader found: its name and line, its value, how sure the
 * reading is (as a number and as a word, so that colour is never alone), and
 * for a field to check, "Requires approval" and what lowered it. A field that
 * is not on the page says so and shows what the reader claimed. Choosing the
 * row lights the box on the page and turns the page to it; a box chosen on the
 * page brings its row into view here.
 */
export function FoundFieldRow({
  field,
  selection,
  onChoose,
  onRevealed,
}: {
  field: FoundField;
  selection: Selection | null;
  onChoose: () => void;
  onRevealed: (what: "row", n: number) => void;
}) {
  const { t } = useTranslation("directions-intake");
  const selected = selection?.id === field.id;
  const reveal = selected && selection.revealRow ? selection.n : null;
  useEffect(() => {
    if (reveal === null) return;
    bringIntoView(document.getElementById(rowId(field)));
    onRevealed("row", reveal);
  }, [reveal, field, onRevealed]);

  const name = t(nameKey(field.key));
  const line = lineOf(field);
  const where = [
    line === null ? null : t("found.row.line", { number: line }),
    field.page === null ? null : t("found.row.page", { page: field.page }),
  ].filter((part) => part !== null);
  const percent = Math.round(field.confidence * 100);
  const missing = field.value === null;
  const reasons = field.uncertain ? lowering(field) : [];
  const hintId = `found-hint-${field.id}`;

  return (
    <li
      id={rowId(field)}
      data-selected={selected}
      className={cn(
        "dx-field flex flex-col gap-2 border-b border-border px-3 py-2.5 last:border-b-0",
        // The tint alone is too faint to tell a chosen row from the rest, and a
        // field with no box on the page has nothing else to show it.
        selected && "bg-accent shadow-[inset_3px_0_0_0_var(--ring)]",
      )}
    >
      <button
        type="button"
        aria-pressed={selected}
        aria-describedby={hintId}
        onClick={onChoose}
        className="flex w-full min-w-0 items-start justify-between gap-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11"
      >
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="fs-12 text-muted-foreground">
            {where.length === 0 ? name : `${name} (${where.join(", ")})`}
          </span>
          {missing ? (
            <span className="fs-14 text-foreground">
              {t("found.row.notOnPage")}
            </span>
          ) : (
            <span className="fs-14 break-words whitespace-pre-line text-foreground">
              {field.value}
            </span>
          )}
        </span>
        <span className="numeral fs-14 flex shrink-0 items-center gap-1 text-muted-foreground">
          <span className="sr-only">
            {t("found.row.confidence", { percent })}
            {", "}
            {t(`found.bands.${confidenceBand(field.confidence)}`)}
          </span>
          <span aria-hidden="true">{percent}%</span>
        </span>
      </button>
      {/* What a press does. The button is named by the words it shows, so a
          person who says them to voice control finds it (WCAG 2.5.3). */}
      <span id={hintId} hidden>
        {t("found.row.select", { label: name })}
      </span>
      {field.claimed !== null ? (
        <p className="fs-14 break-words text-muted-foreground">
          {t("found.row.readerSaid", { text: field.claimed })}
        </p>
      ) : null}
      {field.required && missing ? (
        <p className="fs-14 text-foreground">
          {t("found.row.requiredMissing")}
        </p>
      ) : null}
      {field.uncertain ? (
        <div className="flex flex-col items-start gap-1.5">
          <Badge variant="warning" size="lg">
            <Sparkles aria-hidden="true" />
            {t("found.row.requires")}
          </Badge>
          {reasons.length > 0 ? (
            <ul className="fs-14 flex flex-col gap-0.5 text-muted-foreground">
              {reasons.map((reason) => (
                <li key={reason}>{t(`found.reasons.${reason}`)}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}
