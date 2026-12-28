const MARK = "data-pointing";

/** Whether a mouse, a finger or a pen is what the person used last. */
export const isPointing = () => document.documentElement.hasAttribute(MARK);

/**
 * Marks the page while a mouse, a finger or a pen is what the person used last.
 * The first key takes the mark away. A select and a menu move the keyboard's
 * place to a row by script, and a browser cannot always tell such a move after
 * a press from one after a key: Chromium drew the keyboard's line round the
 * chosen row of a list that the mouse had opened, round every row that the
 * mouse then passed, and round the closed field after the choice. Where the
 * mark is, those lines stay away (menuSkin.ts, select.tsx).
 */
export function watchPointing(): void {
  const mark = (pointing: boolean) => () => {
    document.documentElement.toggleAttribute(MARK, pointing);
  };
  // Capture: a control that keeps the event to itself is still heard.
  const options = { capture: true, passive: true };
  window.addEventListener("pointerdown", mark(true), options);
  window.addEventListener("pointermove", mark(true), options);
  window.addEventListener("keydown", mark(false), options);
}
