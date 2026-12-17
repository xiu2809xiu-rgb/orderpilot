import { describe, expect, it } from "vitest";
import { PAD_X, PAD_Y, exact, padded, percent } from "./boxPadding";

describe("the padding of a box the model placed", () => {
  it("grows a box by a little on every side", () => {
    const [x, y, width, height] = padded([0.2, 0.3, 0.1, 0.02]);
    expect(x).toBeCloseTo(0.2 - PAD_X, 10);
    expect(y).toBeCloseTo(0.3 - PAD_Y, 10);
    expect(width).toBeCloseTo(0.1 + 2 * PAD_X, 10);
    expect(height).toBeCloseTo(0.02 + 2 * PAD_Y, 10);
  });

  it("keeps a box at the edge of the page inside it", () => {
    const [x, y, width, height] = padded([0, 0, 1, 1]);
    expect([x, y, width, height]).toEqual([0, 0, 1, 1]);
    const [, , w] = padded([0.995, 0.5, 0.005, 0.02]);
    expect(0.995 - PAD_X + w).toBeLessThanOrEqual(1.0000001);
  });

  it("leaves the box of a PDF as the server drew it", () => {
    expect(exact([0.1, 0.2, 0.3, 0.04])).toEqual([0.1, 0.2, 0.3, 0.04]);
    expect(exact([])).toEqual([0, 0, 0, 0]);
  });

  it("writes a fraction as a percent of the page", () => {
    expect(percent(0.25)).toBe("25%");
  });
});
