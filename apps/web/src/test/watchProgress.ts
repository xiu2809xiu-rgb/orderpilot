import { onTestFinished } from "vitest";

/**
 * Notes what a button shows of its work, each time that changes: "at rest",
 * "working", "done", or "gone" when it is not on the page. So a test also sees
 * what stood there for a single drawing. The button is given itself, or as a
 * selector when the page may draw another one in its place.
 */
export function watchProgress(which: string | HTMLElement): string[] {
  const seen: string[] = [];
  const note = () => {
    const button =
      typeof which === "string"
        ? document.querySelector<HTMLElement>(which)
        : which;
    const now = button?.isConnected
      ? (button.dataset.progress ?? "at rest")
      : "gone";
    if (seen.at(-1) !== now) seen.push(now);
  };
  note();
  const watch = new MutationObserver(note);
  watch.observe(document.body, {
    subtree: true,
    childList: true,
    attributeFilter: ["data-progress"],
  });
  onTestFinished(() => {
    watch.disconnect();
  });
  return seen;
}
