import { SPARK_INPUT_ID } from "./sparkIds";

export function focusInput() {
  document.getElementById(SPARK_INPUT_ID)?.focus();
}

/** The page's own region, the target of the skip link: where a followed link leads. */
export function focusPage() {
  document.getElementById("main")?.focus({ preventScroll: true });
}

/**
 * Radix wraps Tab round inside every dialog, modal or not, so a keyboard user
 * could never reach the page. Spark is not modal, so the key is stopped before
 * Radix hears it and the browser moves on as it would anywhere else.
 */
export function letTabLeave(node: HTMLElement | null) {
  if (!node) return;
  const stop = (event: KeyboardEvent) => {
    if (event.key === "Tab") event.stopPropagation();
  };
  node.addEventListener("keydown", stop);
  return () => {
    node.removeEventListener("keydown", stop);
  };
}
