/** Elements that take a tab stop with no `tabindex` of their own. */
const NATIVE = [
  "a[href]",
  "button",
  "input",
  "select",
  "textarea",
  // Generous on purpose: a browser focuses only a details' first summary, and
  // no page in the app has a second one.
  "summary",
  '[contenteditable]:not([contenteditable="false"])',
].join(",");

const CANDIDATES = `${NATIVE},[tabindex]`;

/** The options give an answer for `visibility` as well as `display`, where a browser reads them. */
const DRAWN: CheckVisibilityOptions = {
  checkVisibilityCSS: true,
  visibilityProperty: true,
};

function takesTab(element: Element): boolean {
  // A hidden input is never focusable, whatever `tabindex` says.
  if (element.matches('input[type="hidden"]')) return false;
  const index = Number.parseInt(element.getAttribute("tabindex") ?? "", 10);
  // A value that is not a number is ignored by a browser too.
  if (!Number.isNaN(index)) return index >= 0;
  return element.matches(NATIVE);
}

function isDrawn(element: Element): boolean {
  // jsdom has no layout and no `checkVisibility`: there the element is taken as drawn.
  const check: unknown = Reflect.get(element, "checkVisibility");
  return typeof check === "function" ? element.checkVisibility(DRAWN) : true;
}

/**
 * Whether anything inside `region` is in the tab order: a link with an href, a
 * button, an input that is not hidden, a select, a textarea, a summary, an
 * editable element or anything with a `tabindex` of 0 or more, that is not
 * disabled (also through a disabled fieldset), not inside an `inert` branch
 * and is drawn. It returns at the first drawn stop it meets.
 *
 * The page's scroller takes a tab stop of its own only while it holds none, so
 * this has to agree with what axe counts for `scrollable-region-focusable`. A
 * miss that way leaves a scroll box no key can reach (WCAG 2.1.1). A miss the
 * other way adds a tab stop to a page that already has its own.
 */
export function holdsTabStop(region: HTMLElement): boolean {
  for (const element of region.querySelectorAll(CANDIDATES)) {
    if (!takesTab(element)) continue;
    if (element.matches(":disabled")) continue;
    if (element.closest("[inert]")) continue;
    if (!isDrawn(element)) continue;
    return true;
  }
  return false;
}
