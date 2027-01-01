import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { inTurn } from "./inTurn";
import type { PaperPage, PdfReady } from "./paper";
import { SmallPage } from "./SmallPage";

/** The page that a key goes to from page `at`, or null for a key that is not the rail's: with Ctrl, Alt or the Command key held it is the browser's. */
function pageOfKey(
  event: KeyboardEvent,
  at: number,
  last: number,
): number | null {
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  switch (event.key) {
    case "ArrowRight":
    case "ArrowDown":
      return Math.min(last, at + 1);
    case "ArrowLeft":
    case "ArrowUp":
      return Math.max(1, at - 1);
    case "Home":
      return 1;
    case "End":
      return last;
    default:
      return null;
  }
}

/** What a page keeps between itself and the rail's end, for its edge and the ring of the focus: the `p-1` of the rail. */
const EDGE = 4;

/** How far to scroll the rail along one side, so that a page in it is in view whole. */
function toReach(
  page: { start: number; end: number },
  rail: { start: number; end: number },
) {
  const before = page.start - EDGE - rail.start;
  if (before < 0) return before;
  return Math.max(0, page.end + EDGE - rail.end);
}

/**
 * The pages of a paper, small, beside the page where there is room and in a row
 * under it where there is none. Beside it they are never taller than its place
 * or the screen, and stay in sight while a person moves down a tall page. It
 * is one radio group: one tab stop however many pages there are, and the arrow
 * keys, Home and End turn the page. It ends at the first and the last page
 * instead of going round, as pages have an order.
 */
export function PageRail({
  pages,
  current,
  onPage,
  pdf,
  beside,
}: {
  pages: readonly PaperPage[];
  current: number;
  /** Turns the page, which stands there when this returns. */
  onPage: (page: number) => void;
  /** The opened document, once the page itself has been drawn. */
  pdf: PdfReady | undefined;
  /** True beside the page, false in a row under it. */
  beside: boolean;
}) {
  const { t } = useTranslation("directions-intake");
  const rail = useRef<HTMLDivElement>(null);
  const [turns] = useState(inTurn);
  // The page on the screen stays in view in the rail, which scrolls down beside
  // the page and sideways under it. Only the rail scrolls: scrollIntoView would
  // move the page under the person's hands as well.
  useEffect(() => {
    const box = rail.current;
    const page = box?.querySelector(`[data-page="${String(current)}"]`);
    if (!box || !page) return;
    const all = box.getBoundingClientRect();
    const one = page.getBoundingClientRect();
    box.scrollTop += toReach(
      { start: one.top, end: one.bottom },
      { start: all.top, end: all.bottom },
    );
    box.scrollLeft += toReach(
      { start: one.left, end: one.right },
      { start: all.left, end: all.right },
    );
  }, [current, beside]);

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, page: number) => {
    const next = pageOfKey(event, page, pages.length);
    if (next === null) return;
    event.preventDefault();
    if (next === page) return;
    onPage(next);
    const button = rail.current?.querySelector<HTMLElement>(
      `[data-page="${String(next)}"]`,
    );
    // The focus has to be seen, so the screen moves too when it must, and no
    // further than that: the browser's own way puts it in the middle.
    button?.focus({ preventScroll: true });
    button?.scrollIntoView({ block: "nearest" });
  };

  return (
    // Its own pages do not count for its height: it is as tall as the place of
    // the page beside it, which is what `100%` means to the rail in it.
    <div className={cn("min-w-0", beside && "w-18 shrink-0 contain-size")}>
      <div
        ref={rail}
        role="radiogroup"
        aria-label={t("pageView.rail.label")}
        aria-orientation={beside ? "vertical" : "horizontal"}
        // The room around the pages is for their edges and the ring of the focus, which the box would cut off.
        className={cn(
          "-m-1 flex gap-2 p-1",
          beside
            ? // A wider bar would lie over the edge of the page.
              "sticky top-3 max-h-[min(100%,var(--viewer-tall))] flex-col overflow-y-auto [scrollbar-width:thin]"
            : "overflow-x-auto",
        )}
      >
        {pages.map((page) => (
          <SmallPage
            key={page.pageNo}
            page={page}
            current={page.pageNo === current}
            pdf={pdf}
            turns={turns}
            onChoose={() => {
              onPage(page.pageNo);
            }}
            onKeyDown={(event) => {
              onKeyDown(event, page.pageNo);
            }}
          />
        ))}
      </div>
    </div>
  );
}
