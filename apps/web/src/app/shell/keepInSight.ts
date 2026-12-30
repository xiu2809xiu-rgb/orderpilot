/**
 * Brings the control that has the focus back above something that has just
 * opened over the foot of the page (WCAG 2.4.11). Anything else stays where it
 * is, and so does a page whose focus is not behind it: a page must not move
 * under somebody who reads.
 */
export function keepInSight(cover: Element): void {
  const page = document.getElementById("main");
  const focused = document.activeElement;
  if (!page || !focused || focused === page || !page.contains(focused)) return;
  const control = focused.getBoundingClientRect();
  const box = cover.getBoundingClientRect();
  const isBehind =
    control.bottom > box.top &&
    control.top < box.bottom &&
    control.right > box.left &&
    control.left < box.right;
  // A long table that has the focus would jump to its first row.
  const fits = control.height <= box.top - page.getBoundingClientRect().top;
  if (isBehind && fits) focused.scrollIntoView({ block: "nearest" });
}
