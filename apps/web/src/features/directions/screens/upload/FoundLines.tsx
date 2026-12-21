import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { FoundField } from "./foundFields";
import { dropId, droppedLines, restoreId, type LineState } from "./reviewState";

const HEADING =
  "fs-14 border-t border-b border-border bg-muted/50 px-3 py-1.5 font-semibold text-foreground";

/** The words that tell one line from the next: its part number as it stands now. */
function wordsOf(
  fields: readonly FoundField[],
  lineIndex: number,
): string | null {
  const part = fields.find(
    (field) =>
      field.lineIndex === lineIndex && field.key === "lines.partNumber",
  );
  return part ? (part.review.finalValue ?? part.value) : null;
}

/**
 * The item lines, each with Not a line, or Restore once it is dropped. A line
 * the person says is not a line (a heading, a note) is shown dimmed with its
 * words, its fields lose their buttons, and it is out of what must be decided.
 * Adding a line the reader missed is not offered, and the page says so. With
 * no `onDrop` the lines are only read.
 */
export function FoundLines({
  fields,
  lineStates,
  busy,
  onDrop,
  onRestore,
}: {
  fields: readonly FoundField[];
  lineStates: readonly LineState[];
  busy: boolean;
  onDrop?: (lineIndex: number) => void;
  onRestore?: (lineIndex: number) => void;
}) {
  const { t } = useTranslation("directions-intake");
  const headingId = useId();
  const dropped = droppedLines(lineStates);
  const lines = [
    ...new Set(
      fields.flatMap((field) =>
        field.lineIndex === null ? [] : [field.lineIndex],
      ),
    ),
  ].sort((a, b) => a - b);
  if (lines.length === 0) return null;
  return (
    <section aria-labelledby={headingId}>
      <h3 id={headingId} className={HEADING}>
        {t("found.lines.title", { count: lines.length })}
      </h3>
      <ul>
        {lines.map((lineIndex) => {
          const number = lineIndex + 1;
          const words = wordsOf(fields, lineIndex);
          const gone = dropped.has(lineIndex);
          return (
            <li
              key={lineIndex}
              className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2 last:border-b-0"
            >
              <span
                className={cn(
                  "fs-14 min-w-0 break-words",
                  gone && "opacity-60",
                )}
              >
                {words === null
                  ? t("found.lines.line", { number })
                  : t("found.lines.lineWith", { number, text: words })}
                {gone ? ` (${t("found.lines.dropped")})` : ""}
              </span>
              {gone && onRestore ? (
                <Button
                  id={restoreId(lineIndex)}
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  aria-label={t("found.lines.restoreLabel", { number })}
                  onClick={() => {
                    onRestore(lineIndex);
                  }}
                  className="pointer-coarse:h-11"
                >
                  {t("found.lines.restore")}
                </Button>
              ) : null}
              {!gone && onDrop ? (
                <Button
                  id={dropId(lineIndex)}
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  aria-label={t("found.lines.dropLabel", { number })}
                  onClick={() => {
                    onDrop(lineIndex);
                  }}
                  className="pointer-coarse:h-11"
                >
                  {t("found.lines.drop")}
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>
      {onDrop ? (
        <p className="fs-14 border-t border-border px-3 py-2 text-muted-foreground">
          {t("found.lines.addNote")}
        </p>
      ) : null}
    </section>
  );
}
