import { afterEach, describe, expect, it, vi } from "vitest";
import { springEase, tokenSpring } from "./spring";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the spring the press releases with", () => {
  it("starts at 0, ends at 1 and overshoots by under 5 percent at the token values", () => {
    const spring = springEase(260, 28);
    expect(spring.css).toMatch(/^linear\(0, /);
    expect(spring.css).toMatch(/, 1\)$/);
    expect(spring.peak).toBeGreaterThanOrEqual(1);
    expect(spring.peak).toBeLessThan(1.05);
    expect(spring.ms).toBeGreaterThanOrEqual(150);
    expect(spring.ms).toBeLessThanOrEqual(600);
  });

  it("follows the stiffness and the damping: a looser spring overshoots more and lasts longer", () => {
    const tokens = springEase(260, 28);
    const loose = springEase(260, 8);
    expect(loose.peak).toBeGreaterThan(1.3);
    expect(loose.ms).toBeGreaterThan(tokens.ms);
    expect(springEase(520, 28).ms).toBeLessThan(tokens.ms);
  });

  it("reads the two tokens from the page, and falls back where the page has none", () => {
    expect(tokenSpring()).toEqual(springEase(260, 28));
    vi.spyOn(window, "getComputedStyle").mockReturnValue({
      getPropertyValue: (name: string) =>
        name === "--spring-stiffness" ? " 100" : " 10",
    } as CSSStyleDeclaration);
    expect(tokenSpring()).toEqual(springEase(100, 10));
    expect(tokenSpring().css).not.toBe(springEase(260, 28).css);
  });
});
