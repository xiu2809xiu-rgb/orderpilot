/** The spring tokens' fallbacks, for a page where the stylesheet is not there (the test runner). */
const STIFFNESS = 260;
const DAMPING = 28;
/** A spring is sampled this many times into a CSS `linear()` easing. */
const SAMPLES = 24;
const STEP = 0.001;

export interface SpringEase {
  /** A CSS `linear()` timing function that follows the spring from 0 to 1. */
  css: string;
  /** How long the spring takes to settle, in milliseconds. */
  ms: number;
  /** The highest value it reaches, 1 being the rest (1.04 is 4 percent overshoot). */
  peak: number;
}

const cache = new Map<string, SpringEase>();

/**
 * The spring of a unit mass on a rest position at 1, worked out by stepping its
 * motion, so the easing follows `--spring-stiffness` and `--spring-damping`
 * (styles/tokens.css) and a change of the tokens moves it. CSS cannot read a
 * spring, but it can follow a list of points, so the points go out as
 * `linear()`. Settled means within 1 percent of rest (0.03 degrees of a 3 degree tilt) and slower than 0.05
 * a second, which at the tokens' values is about 380 ms with a peak 0.3 percent over rest.
 */
export function springEase(stiffness: number, damping: number): SpringEase {
  const key = `${String(stiffness)}/${String(damping)}`;
  const known = cache.get(key);
  if (known) return known;
  const path: number[] = [0];
  let x = 0;
  let v = 0;
  let peak = 0;
  let settled = 0;
  // Semi-implicit Euler at 1 ms is exact enough for a curve drawn in 24 points.
  for (let step = 1; step <= 2000; step += 1) {
    v += (-stiffness * (x - 1) - damping * v) * STEP;
    x += v * STEP;
    path.push(x);
    peak = Math.max(peak, x);
    settled = Math.abs(x - 1) < 0.01 && Math.abs(v) < 0.05 ? settled + 1 : 0;
    if (settled >= 20) break;
  }
  const last = path.length - 1;
  const points = Array.from({ length: SAMPLES + 1 }, (_, index) => {
    const value = path[Math.round((index / SAMPLES) * last)] ?? 1;
    return index === SAMPLES ? 1 : Math.round(value * 1000) / 1000;
  });
  const made = {
    css: `linear(${points.join(", ")})`,
    ms: Math.min(600, Math.max(150, last)),
    peak,
  };
  cache.set(key, made);
  return made;
}

/** The spring of the page's own tokens. */
export function tokenSpring(): SpringEase {
  const style =
    typeof document === "undefined"
      ? null
      : getComputedStyle(document.documentElement);
  const read = (name: string, fallback: number) => {
    const value = Number.parseFloat(style?.getPropertyValue(name) ?? "");
    return Number.isFinite(value) && value > 0 ? value : fallback;
  };
  return springEase(
    read("--spring-stiffness", STIFFNESS),
    read("--spring-damping", DAMPING),
  );
}
