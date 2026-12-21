/** [x, y, width, height] as fractions of the page, from its top left corner. */
export type PageBox = readonly number[];

/**
 * How far a box of a picture is grown on each side, as a share of the page. A
 * model places a line by eye, so its box is approximate; a little room round
 * it keeps the printed line inside the frame (ADR 0085). The box of a PDF is
 * exact and is never padded.
 */
export const PAD_X = 0.008;
export const PAD_Y = 0.006;

const clamp = (value: number) => Math.min(1, Math.max(0, value));

/** The box grown by the padding, kept inside the page. */
export function padded(box: PageBox): [number, number, number, number] {
  const [x = 0, y = 0, width = 0, height = 0] = box;
  const left = clamp(x - PAD_X);
  const top = clamp(y - PAD_Y);
  const right = clamp(x + width + PAD_X);
  const bottom = clamp(y + height + PAD_Y);
  return [left, top, right - left, bottom - top];
}

/** The box as it is, as a tuple. */
export function exact(box: PageBox): [number, number, number, number] {
  const [x = 0, y = 0, width = 0, height = 0] = box;
  return [x, y, width, height];
}

export const percent = (fraction: number) => `${String(fraction * 100)}%`;
