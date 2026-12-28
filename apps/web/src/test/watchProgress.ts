import { onTestFinished } from "vitest";

/**
 * Notes what the button this selector finds shows of its work, each time that
 * changes: "at rest", "working", "done", or "gone" when it is not on the page.
 * So a test also sees what stood there for a single drawing.
 */
export function watchProgress(selector: string): string[] {
  const seen: string[] = [];
  const note = () => {
    const button = document.querySelector<HTMLElement>(selector);
    const now = button ? (button.dataset.progress ?? "at rest") : "gone";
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
