import { useEffect, type RefObject } from "react";
import { holdsTabStop } from "./holdsTabStop";

/** Set on `main` from a focus that came with a Tab key, until focus leaves it. */
export const TAB_FOCUS_MARK = "data-tab-focus";

/** What moves an element in or out of the tab order, besides being added or removed. */
const TAB_ORDER_ATTRIBUTES = [
  "disabled",
  "tabindex",
  "hidden",
  "inert",
  "href",
  "contenteditable",
];

/**
 * Whether a focus on `main` came from a person pressing Tab. A script's focus
 * (the page arrival, the skip link) must show no ring round the whole page, so
 * `:focus-visible` alone cannot tell the two apart: after a keyboard page
 * change it would match the script's focus too. A press of any other key or
 * of a pointer before the focus, or the release of a key, means it was not a
 * Tab.
 *
 * The mark survives a switch to another window and back. When the window
 * loses focus the browser fires `blur` on `main`, but `main` stays the
 * document's active element; when focus moves to another element of the page
 * it does not. So a blur with `main` still active means the window went, not
 * the focus, and the mark stays: on the return the ring is still there. A
 * focus that merely arrives with the window sets no mark, because a script's
 * focus after a page change by keyboard arrives the same way and would draw a
 * ring round the whole page at every return to the window. One case is left
 * out on purpose: a Tab pressed in the browser's own chrome that lands on
 * `main` shows the page no keydown, so there is no ring there, which is the
 * safe side.
 */
function followTab(main: HTMLElement): () => void {
  let afterTab = false;
  const onKeyDown = (event: KeyboardEvent) => {
    afterTab = event.key === "Tab";
  };
  const forget = () => {
    afterTab = false;
  };
  // Alt+Tab is a Tab keydown whose keyup the page never sees: it must not
  // linger and turn a script's focus on the return into a person's.
  const onWindowBlur = forget;
  const onFocus = () => {
    if (afterTab) main.setAttribute(TAB_FOCUS_MARK, "");
  };
  const onBlur = () => {
    if (document.activeElement === main) return;
    main.removeAttribute(TAB_FOCUS_MARK);
  };
  document.addEventListener("keydown", onKeyDown, true);
  document.addEventListener("keyup", forget, true);
  document.addEventListener("pointerdown", forget, true);
  window.addEventListener("blur", onWindowBlur);
  main.addEventListener("focus", onFocus);
  main.addEventListener("blur", onBlur);
  return () => {
    document.removeEventListener("keydown", onKeyDown, true);
    document.removeEventListener("keyup", forget, true);
    document.removeEventListener("pointerdown", forget, true);
    window.removeEventListener("blur", onWindowBlur);
    main.removeEventListener("focus", onFocus);
    main.removeEventListener("blur", onBlur);
    main.removeAttribute(TAB_FOCUS_MARK);
  };
}

/**
 * Makes the page's scroller reachable by keyboard (WCAG 2.1.1). `main` is the
 * one box that scrolls the page. While a loading shape taller than the screen
 * fills it, it scrolls and holds nothing that takes Tab, so no key could move
 * it. It is a tab stop (`tabindex="0"`) exactly while it overflows and holds
 * no tab stop of its own, and `-1` otherwise. The attribute is never removed:
 * the skip link and the page arrival focus `main` by script and need it.
 *
 * The attribute is written here, as `ScrollRegion` does, not through React.
 * The JSX gives `tabIndex={-1}` every time, so React sees no change between
 * renders and never writes it back, and a flip of the stop re-renders nothing,
 * least of all the page inside `main`. Focus is never moved: a flip while
 * `main` has focus leaves it there.
 *
 * It is worked out again when `main` or the page inside it changes size, and
 * when the content changes. Changes in one frame make one working-out. A change
 * of drawing through `class`, `style` or `open`, with no change of size or of
 * children, is not seen: no page does that, and watching those attributes would
 * cost a working-out on every hover and transition.
 */
export function useScrollerStop(main: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const element = main.current;
    if (!element) return;

    const work = () => {
      const overflows =
        element.scrollHeight > element.clientHeight ||
        element.scrollWidth > element.clientWidth;
      const value = overflows && !holdsTabStop(element) ? "0" : "-1";
      if (element.getAttribute("tabindex") !== value) {
        element.setAttribute("tabindex", value);
      }
    };

    let frame = 0;
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        work();
      });
    };

    const resizes = new ResizeObserver(schedule);
    // The page's <div> is a new node after every page change, so each change
    // of the children looks again at what is watched.
    const watched = new Set<Element>();
    const watchPage = () => {
      for (const node of watched) {
        if (node.parentElement !== element) {
          resizes.unobserve(node);
          watched.delete(node);
        }
      }
      for (const child of element.children) {
        if (!watched.has(child)) {
          resizes.observe(child);
          watched.add(child);
        }
      }
    };
    resizes.observe(element);
    watchPage();

    const changes = new MutationObserver((records) => {
      // `main`'s own tabindex is what this hook writes: not a change of the page.
      const page = records.filter(
        (record) => record.type !== "attributes" || record.target !== element,
      );
      if (page.length === 0) return;
      watchPage();
      schedule();
    });
    changes.observe(element, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: TAB_ORDER_ATTRIBUTES,
    });

    work();
    const stopFollowing = followTab(element);
    return () => {
      stopFollowing();
      changes.disconnect();
      resizes.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [main]);
}
