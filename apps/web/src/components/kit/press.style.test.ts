import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { must } from "@/test/must";

// jsdom draws no CSS, so this reads the stylesheet: the press must move by
// transform alone, on the motion tokens, and switch off under reduced motion.
const css = readFileSync(path.join(import.meta.dirname, "kit.css"), "utf8");
const press = css.slice(css.indexOf("/* The press of a card"));

/** The declarations of every rule in the press part, as [selector, property, value]. */
function declarations(source: string) {
  const out: [string, string, string][] = [];
  for (const rule of source.matchAll(/([^{}@]+)\{([^{}]*)\}/g)) {
    const selector = must(rule[1])
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .trim();
    for (const line of must(rule[2]).matchAll(/([\w-]+):\s*([^;]+);/g)) {
      out.push([selector, must(line[1]), must(line[2]).replace(/\s+/g, " ")]);
    }
  }
  return out;
}

const all = declarations(press);
const tilt = all.filter(([selector]) => selector.includes("[data-press"));
const reduced = declarations(
  press.slice(press.indexOf("@media (prefers-reduced")),
);

describe("the press of a card, in kit.css", () => {
  it("is in the stylesheet", () => {
    expect(press.startsWith("/* The press of a card")).toBe(true);
    expect(tilt.length).toBeGreaterThan(0);
  });

  it("moves by transform alone: no layout property changes", () => {
    const moved = all
      .map(([, property]) => property)
      .filter((property) => property !== "perspective");
    for (const property of moved) {
      expect(["transform", "transition", "box-shadow"], property).toContain(
        property,
      );
    }
    // The tilt rules themselves touch nothing but the transform and its transition.
    for (const [selector, property] of tilt) {
      expect(["transform", "transition"], `${selector} ${property}`).toContain(
        property,
      );
    }
    expect(press).not.toMatch(
      /\b(top|left|right|bottom|width|height|margin|padding):/,
    );
  });

  it("rotates and scales from the variables the handler sets", () => {
    const transform = tilt.find(([, property]) => property === "transform");
    expect(transform?.[2]).toContain("rotateX(var(--press-rx, 0deg))");
    expect(transform?.[2]).toContain("rotateY(var(--press-ry, 0deg))");
    expect(transform?.[2]).toContain("scale(var(--press-scale, 1))");
  });

  it("times the press with the motion tokens and the release with the spring it is handed", () => {
    const transitions = tilt
      .filter(([, property]) => property === "transition")
      .map(([, , value]) => value)
      .join(" ");
    expect(transitions).toContain(
      "transform var(--motion-fast) var(--ease-out)",
    );
    expect(transitions).toContain(
      "transform var(--motion-base) var(--ease-out)",
    );
    expect(transitions).toContain(
      "transform var(--press-ms) var(--press-ease)",
    );
    // No time or curve of its own: every number in a transition is a variable.
    expect(transitions).not.toMatch(/\d+m?s\b/);
    expect(transitions).not.toMatch(/cubic-bezier/);
  });

  it("removes the transform and its transition under reduced motion, not just shortens them", () => {
    expect(press).toContain("@media (prefers-reduced-motion: reduce)");
    expect(reduced.find(([, p]) => p === "transform")?.[2]).toBe("none");
    const transition = reduced.find(([, p]) => p === "transition");
    expect(transition?.[2]).not.toContain("transform");
  });

  it("tints a pressed card over its own fill, and never stops a scroll that starts on it", () => {
    const tint = all.find(
      ([selector]) => selector === ".kit-press-face:active",
    );
    expect(tint?.[1]).toBe("box-shadow");
    // The card keeps its fill and sheen: the tint is an inset shadow over them,
    // after the card's own shadow, never a new background colour.
    expect(tint?.[2]).toBe(
      "var(--dx-card-shadow), inset 0 0 0 100vmax var(--dx-hover-bg)",
    );
    expect(
      all.some(
        ([selector, property]) =>
          selector === ".kit-press-face:active" &&
          property === "background-color",
      ),
    ).toBe(false);
    expect(press).not.toMatch(/touch-action:\s*none/);
  });
});
