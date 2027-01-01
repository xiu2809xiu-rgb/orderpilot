import { useLayoutEffect, useState, type RefObject } from "react";
import { appPage } from "./appPage";

/** From this width on, in rem, the small pages stand beside the page: they take 4.5 of it, and 24 are left for the page. */
const BESIDE_FROM = 28.5;

const rem = () =>
  Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;

/**
 * The room that a viewer has, which the window does not tell: a side menu and a
 * second column take from its width, and the strip of open records and a notice
 * from its height. Gives whether the small pages have room beside the page, and
 * writes how tall the app's page is on the viewer, for pdf.css. Both are known
 * before the first paint.
 */
export function useRoom(viewer: RefObject<HTMLElement | null>): {
  beside: boolean;
} {
  const [beside, setBeside] = useState(false);
  useLayoutEffect(() => {
    const node = viewer.current;
    if (!node) return;
    const page = appPage();
    const measure = () => {
      // A pixel less is only how a browser rounds: pdf.css gives a viewer beside the fields just this width.
      setBeside(node.offsetWidth >= BESIDE_FROM * rem() - 1);
      if (page)
        node.style.setProperty("--main-tall", `${String(page.clientHeight)}px`);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    if (page) observer.observe(page);
    return () => {
      observer.disconnect();
    };
  }, [viewer]);
  return { beside };
}
