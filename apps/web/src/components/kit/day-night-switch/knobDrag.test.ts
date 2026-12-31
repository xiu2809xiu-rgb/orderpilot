import { describe, expect, it } from "vitest";
import { must } from "@/test/must";
import { DRAG_AFTER, GIVE, KnobDrag, THROW_WITHIN_MS } from "./knobDrag";

/** At this width the knob's way is 33 px, so one pixel is a 33rd of it. */
const WIDTH = 69;
const PIXEL = 1 / 33;

/** A press at 200 px, on a knob that stands on the day side unless it says so. */
function press(day = 1) {
  return new KnobDrag({ x: 200, at: 1000, day, width: WIDTH });
}

/** Goes to each place, slowly enough to be no throw, and says where the knob is then. */
function slowly(drag: KnobDrag, ...places: number[]): number {
  const shown = places.map((x, step) => drag.moveTo(x, 1100 + step * 100));
  return must(shown.at(-1));
}

describe("KnobDrag", () => {
  it("is still a press while it has moved four pixels or less, to either side", () => {
    const drag = press();
    expect(drag.moveTo(200 - DRAG_AFTER, 1020)).toBeNull();
    expect(drag.moveTo(200 + DRAG_AFTER, 1040)).toBeNull();
    expect(drag.release()).toBeNull();
  });

  it("starts from where the knob stands, with no jump of the first pixels", () => {
    expect(slowly(press(1), 195)).toBeCloseTo(1 - PIXEL);
    expect(slowly(press(0), 205)).toBeCloseTo(PIXEL);
  });

  it("follows the pointer pixel by pixel, there and back", () => {
    const drag = press(1);
    expect(slowly(drag, 190)).toBeCloseTo(1 - 6 * PIXEL);
    expect(slowly(drag, 190, 176)).toBeCloseTo(1 - 20 * PIXEL);
    expect(slowly(drag, 190, 176, 194)).toBeCloseTo(1 - 2 * PIXEL);
  });

  it("takes the knob from the middle of its glide", () => {
    expect(slowly(press(0.4), 210)).toBeCloseTo(0.4 + 6 * PIXEL);
  });

  it("measures its way by the switch's own width, which is larger on touch", () => {
    const drag = new KnobDrag({ x: 200, at: 1000, day: 1, width: 2 * WIDTH });
    expect(slowly(drag, 190)).toBeCloseTo(1 - 3 * PIXEL);
  });

  it("gives a little past either end, less and less, and never more than its share", () => {
    const byDay = slowly(press(1), 206);
    const furtherByDay = slowly(press(1), 400);
    expect(byDay).toBeGreaterThan(1);
    expect(furtherByDay).toBeGreaterThan(byDay);
    expect(furtherByDay).toBeLessThanOrEqual(1 + GIVE);
    const byNight = slowly(press(0), 194);
    const furtherByNight = slowly(press(0), 0);
    expect(byNight).toBeLessThan(0);
    expect(furtherByNight).toBeLessThan(byNight);
    expect(furtherByNight).toBeGreaterThanOrEqual(-GIVE);
  });

  it("comes to rest on the nearer side", () => {
    const overHalf = press(1);
    slowly(overHalf, 200 - DRAG_AFTER - 17);
    expect(overHalf.release()).toBe(false);
    const underHalf = press(1);
    slowly(underHalf, 200 - DRAG_AFTER - 16);
    expect(underHalf.release()).toBe(true);
  });

  it("takes exactly half way for the day, from either side", () => {
    const fromTheDay = press(1);
    slowly(fromTheDay, 200 - DRAG_AFTER - 16.5);
    expect(fromTheDay.release()).toBe(true);
    const fromTheNight = press(0);
    slowly(fromTheNight, 200 + DRAG_AFTER + 16.5);
    expect(fromTheNight.release()).toBe(true);
  });

  it("is thrown over by a quick move that ends before half way", () => {
    const toTheNight = press(1);
    toTheNight.moveTo(190, 1020);
    expect(toTheNight.release()).toBe(false);
    const toTheDay = press(0);
    toTheDay.moveTo(210, 1020);
    expect(toTheDay.release()).toBe(true);
  });

  it("is thrown back by a quick move that ends past half way", () => {
    const drag = press(1);
    slowly(drag, 180, 172);
    // It still stands nearer to the night, and goes quickly towards the day.
    expect(drag.moveTo(179, 1210)).toBeLessThan(0.5);
    expect(drag.release()).toBe(true);
  });

  it("counts from half a pixel a millisecond as a throw, and less as none", () => {
    const thrown = press(1);
    thrown.moveTo(190, 1020);
    expect(thrown.release()).toBe(false);
    const carried = press(1);
    carried.moveTo(190, 1021);
    expect(carried.release()).toBe(true);
  });

  it("throws nothing when the pointer rested before it let go", () => {
    const drag = press(1);
    drag.moveTo(188, 1010);
    drag.moveTo(188, 1010 + THROW_WITHIN_MS + 1);
    expect(drag.release()).toBe(true);
  });

  it("stays a drag that comes back to where it began", () => {
    const drag = press(1);
    slowly(drag, 190, 200);
    expect(drag.release()).toBe(true);
  });

  it("does without a size: the smallest drag goes to the end", () => {
    const drag = new KnobDrag({ x: 200, at: 1000, day: 1, width: 0 });
    slowly(drag, 190);
    expect(drag.release()).toBe(false);
  });
});
