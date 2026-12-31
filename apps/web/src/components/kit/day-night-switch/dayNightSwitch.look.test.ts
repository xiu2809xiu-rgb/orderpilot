import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { contrast, parseColor } from "@/styles/contrast";
import { must } from "@/test/must";
import { WAY } from "./knobDrag";

const css = readFileSync(
  path.join(import.meta.dirname, "dayNightSwitch.css"),
  "utf8",
);

/** The first group of a pattern that the style sheet holds exactly once. */
function only(pattern: RegExp): string {
  const found = [...css.matchAll(pattern)];
  expect(found, String(pattern)).toHaveLength(1);
  return must(must(found[0])[1]);
}

/** Two shades of one part: by day and by night. */
function shades(pattern: RegExp) {
  const [found] = [...css.matchAll(pattern)];
  return {
    day: parseColor(must(found?.[1])),
    night: parseColor(must(found?.[2])),
  };
}

const knob = shades(
  /--dn-knob: color-mix\(in oklab, (#\w{6}) var\(--dn-share\), (#\w{6})\)/g,
);
const sky = shades(
  /background: color-mix\(in oklab, (#\w{6}) var\(--dn-share\), (#\w{6})\)/g,
);
const sun = parseColor(only(/--dn-sun: (#\w{6});/g));
const moon = parseColor(only(/--dn-moon: (#\w{6});/g));

describe("dayNightSwitch.css", () => {
  it("lets the sun and the moon stand out from the knob, at 3:1 or more", () => {
    expect(contrast(sun, knob.day)).toBeGreaterThanOrEqual(3);
    expect(contrast(moon, knob.night)).toBeGreaterThanOrEqual(3);
  });

  it("lets the stars stand out from the night, and tells the two skies apart", () => {
    expect(contrast(moon, sky.night)).toBeGreaterThanOrEqual(3);
    expect(contrast(sky.day, sky.night)).toBeGreaterThanOrEqual(3);
  });

  it("moves the knob by the way that a drag counts with", () => {
    const way = Number(
      only(
        /\.dn-knob \{\s*transform: translate\(calc\(18px \+ var\(--dn-day\) \* (\d+)px\), 18px\)/g,
      ),
    );
    // The picture is 69 units wide, and so is the switch's own shape.
    expect(way / 69).toBeCloseTo(WAY);
    expect(only(/aspect-ratio: (\d+ \/ \d+);/g)).toBe("69 / 36");
  });

  it("draws the edge itself where a contrast theme takes it away", () => {
    expect(css).toMatch(
      /@media \(forced-colors: active\) \{\s*\.dn-switch \{\s*border: 1px solid ButtonText;/,
    );
  });

  it("follows a finger without a glide", () => {
    expect(css).toMatch(
      /\.dn-switch\[data-held\] \{\s*transition-duration: 0ms;/,
    );
  });
});
