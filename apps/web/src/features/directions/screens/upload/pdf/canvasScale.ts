/** The most pixels one canvas holds: 4,096 squared. Browsers refuse or blank a bigger one. */
export const MAX_CANVAS_PIXELS = 16_777_216;
/** The longest side of one canvas. */
export const MAX_CANVAS_SIDE = 16_384;

/** The device pixel ratio is kept in this range: above 2 costs memory and shows nothing a person can see. */
export function clampedRatio(devicePixelRatio: number): number {
  if (!Number.isFinite(devicePixelRatio)) return 1;
  return Math.min(2, Math.max(1, devicePixelRatio));
}

/**
 * The scale to draw a page at, in canvas pixels per point of the page: its
 * width on screen times the clamped ratio, lowered when the page would be
 * more pixels than a canvas holds or longer than one side may be.
 */
export function canvasScale(
  cssWidth: number,
  page: { widthPt: number; heightPt: number },
  devicePixelRatio: number,
): number {
  const wanted = (cssWidth * clampedRatio(devicePixelRatio)) / page.widthPt;
  const byArea = Math.sqrt(MAX_CANVAS_PIXELS / (page.widthPt * page.heightPt));
  const bySide = MAX_CANVAS_SIDE / Math.max(page.widthPt, page.heightPt);
  return Math.min(wanted, byArea, bySide);
}
