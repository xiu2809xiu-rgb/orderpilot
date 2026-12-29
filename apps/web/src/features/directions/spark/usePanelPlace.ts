import { useLayoutEffect } from "react";

/** The shell's strip at the foot of the page, where the analytics card is drawn. */
const DOCK = ".dx-dock";

/** What spark.css reads, each in pixels of the window. */
const TOP = "--spark-top";
const LEFT = "--spark-left";
const FOOT = "--spark-dock";

/**
 * Where the panel may stand: under the top bar, beside the side menu, and above
 * the strip at the foot of the page, whose two buttons must stay in reach on a
 * first visit. The page's own region fills just that place, so its box is
 * measured: a height written down would be wrong on a touch screen, where the
 * bar is taller, and again once the strip of open records is there. Spark only
 * looks at these boxes, which belong to the shell. It is measured before the
 * first paint, so the panel does not open in one place and move to another.
 */
export function usePanelPlace() {
  useLayoutEffect(() => {
    const root = document.documentElement;
    const page = document.getElementById("main");
    const dock = document.querySelector(DOCK);
    const say = (name: string, px: number) => {
      root.style.setProperty(name, `${String(Math.max(0, Math.round(px)))}px`);
    };
    const measure = () => {
      if (page) {
        const { top, left } = page.getBoundingClientRect();
        say(TOP, top);
        say(LEFT, left);
      }
      const strip = dock?.getBoundingClientRect();
      // Empty, the strip has no height and keeps nothing from the panel.
      say(FOOT, strip && strip.height > 0 ? window.innerHeight - strip.top : 0);
    };
    measure();
    window.addEventListener("resize", measure);
    const watcher = new ResizeObserver(measure);
    for (const box of [page, dock]) if (box) watcher.observe(box);
    return () => {
      window.removeEventListener("resize", measure);
      watcher.disconnect();
      for (const name of [TOP, LEFT, FOOT]) root.style.removeProperty(name);
    };
  }, []);
}
