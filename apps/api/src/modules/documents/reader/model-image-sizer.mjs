// The size a vision model sees a page image at, worked out by us so that the
// pixel boxes it returns are pixels of the image we sent (ADR 0085). The rule is
// the one the Claude API documents: a model resizes to the largest
// aspect-preserving size that fits its edge and its visual-token limit, and an
// image costs ceil(w / 28) * ceil(h / 28) tokens. We send that size ourselves,
// so the model never resizes and never upscales.

const PATCH = 28;

/** Claude 4.7 and later read up to 2576 px and 4784 visual tokens. */
export const HIGH_RESOLUTION_TIER = Object.freeze({
  name: "high",
  maxEdge: 2576,
  maxTokens: 4784,
});
/** Every other model: 1568 px and 1568 visual tokens. */
export const STANDARD_TIER = Object.freeze({
  name: "standard",
  maxEdge: 1568,
  maxTokens: 1568,
});

const MODEL_ID =
  /^claude-(?:opus|sonnet|haiku)-(\d{1,2})(?:-(\d{1,2}))?(?:$|-)/;

/**
 * The tier of a model id. An id that is not recognised gets the standard tier:
 * a smaller image only costs detail, a larger one would shift every box.
 */
export function tierOf(modelId) {
  const found = MODEL_ID.exec(modelId);
  if (found === null) return STANDARD_TIER;
  const major = Number(found[1]);
  const minor = found[2] === undefined ? 0 : Number(found[2]);
  const high = major > 4 || (major === 4 && minor >= 7);
  return high ? HIGH_RESOLUTION_TIER : STANDARD_TIER;
}

/** Python's round(): exact halves go to the even neighbour, as the API does. */
function roundHalfEven(value) {
  const floor = Math.floor(value);
  const diff = value - floor;
  if (diff < 0.5) return floor;
  if (diff > 0.5) return floor + 1;
  return floor % 2 === 0 ? floor : floor + 1;
}

/** The visual tokens of an image of this size. */
export function visualTokensOf(width, height) {
  return Math.ceil(width / PATCH) * Math.ceil(height / PATCH);
}

export class ModelImageSizer {
  /**
   * @param {{ maxEdge: number, maxTokens: number }} tier
   * @param {number} longEdge Our own cap on the long edge, never above the tier's.
   */
  constructor(tier, longEdge = tier.maxEdge) {
    this.maxEdge = Math.min(tier.maxEdge, longEdge);
    this.maxTokens = tier.maxTokens;
  }

  fits(width, height) {
    return (
      Math.ceil(width / PATCH) * PATCH <= this.maxEdge &&
      Math.ceil(height / PATCH) * PATCH <= this.maxEdge &&
      visualTokensOf(width, height) <= this.maxTokens
    );
  }

  /** The size to send: the same size when it already fits, never larger. */
  sizeOf(width, height) {
    if (!Number.isInteger(width) || !Number.isInteger(height)) {
      throw new RangeError("An image side must be a whole number.");
    }
    if (width < 1 || height < 1) {
      throw new RangeError("An image side must be at least 1 px.");
    }
    if (this.fits(width, height)) return { width, height };
    if (height > width) {
      const turned = this.sizeOf(height, width);
      return { width: turned.height, height: turned.width };
    }
    const aspect = width / height;
    let low = 1;
    let high = width;
    while (low + 1 < high) {
      const mid = Math.floor((low + high) / 2);
      if (this.fits(mid, Math.max(roundHalfEven(mid / aspect), 1))) low = mid;
      else high = mid;
    }
    return { width: low, height: Math.max(roundHalfEven(low / aspect), 1) };
  }
}
