import { useRef, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { useOnScreen } from "@/components/kit/env";
import type { InTurn } from "./inTurn";
import type { PaperPage, PdfReady } from "./paper";
import { useSmallDrawing } from "./useSmallDrawing";

/**
 * One page of the rail: a small picture of it over its number, as a radio. The
 * picture is drawn once it comes into view and its turn has come; until then,
 * and if it cannot be drawn, a white page stands there with its number. Of a
 * very long page it shows the top, so that it takes no more room than two
 * others. The page on the screen has a thicker edge and a darker number, so it
 * is never marked by colour alone.
 */
export function SmallPage({
  page,
  current,
  pdf,
  turns,
  onChoose,
  onKeyDown,
}: {
  page: PaperPage;
  current: boolean;
  /** The opened document, once the page itself has been drawn: that one goes first. */
  pdf: PdfReady | undefined;
  turns: InTurn;
  onChoose: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
}) {
  const { t } = useTranslation("directions-intake");
  const canvas = useRef<HTMLCanvasElement>(null);
  const seen = useOnScreen(canvas, { once: true });
  const drawn = useSmallDrawing(canvas, {
    pdf: seen ? pdf : undefined,
    page,
    turns,
  });
  return (
    <button
      type="button"
      role="radio"
      aria-checked={current}
      aria-label={t("pageView.rail.page", { page: page.pageNo })}
      tabIndex={current ? 0 : -1}
      data-page={page.pageNo}
      onClick={onChoose}
      onKeyDown={onKeyDown}
      className="group flex w-14 shrink-0 scroll-m-1 flex-col items-center gap-1 rounded-(--radius-control)"
    >
      <canvas
        ref={canvas}
        aria-hidden="true"
        data-drawn={drawn}
        className="dx-pdf-sheet max-h-28 w-full rounded-sm object-cover object-top ring-1 ring-border group-hover:ring-(color:--border-strong) group-aria-checked:ring-2 group-aria-checked:ring-primary"
        style={{
          aspectRatio: `${String(page.widthPt)} / ${String(page.heightPt)}`,
        }}
      />
      <span className="fs-12 numeral text-muted-foreground group-aria-checked:font-medium group-aria-checked:text-foreground">
        {page.pageNo}
      </span>
    </button>
  );
}
