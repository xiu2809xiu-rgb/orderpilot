/**
 * Gives the keyboard's place to the page's heading. For when what had it is
 * gone and nothing near it can take it, so it never falls to the top of the
 * page.
 */
export function focusHeading(): void {
  const page = document.querySelector("main") ?? document;
  const heading = page.querySelector<HTMLElement>("h1, h2");
  if (!heading) return;
  // -1 so the heading takes focus from a script without joining the tab order.
  heading.tabIndex = -1;
  heading.focus();
}
