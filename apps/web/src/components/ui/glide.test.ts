import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { tokenSpring } from "@/components/kit/spring";
import { fakeMotion, type FakeRun } from "@/test/fakeMotion";
import { must } from "@/test/must";
import { watchGlide } from "./glide";

// What the watch asks the browser for. That it can be seen, and that it starts
// and ends where the entries stand, is measured in a real browser
// (apps/e2e/tests/motion.spec.ts).

const PLACES = {
  first: new DOMRect(10, 20, 60, 36),
  second: new DOMRect(80, 20, 100, 36),
  third: new DOMRect(190, 60, 70, 40),
};
type Name = keyof typeof PLACES;

let strip: HTMLElement;
let runs: FakeRun[];
let end: () => void;

const entry = (name: Name) =>
  must(strip.querySelector<HTMLElement>(`[data-name=${name}]`));

/** Marks one entry as the current one, or none, and lets the watch hear of it. */
async function pick(name: Name | null) {
  for (const each of strip.querySelectorAll<HTMLElement>("[data-name]")) {
    if (each.dataset.name === name) each.setAttribute("aria-current", "page");
    else each.removeAttribute("aria-current");
  }
  await heard();
}
/** A MutationObserver is told in a moment of its own. */
const heard = () =>
  new Promise<void>((done) => {
    setTimeout(done);
  });
const onItsWay = () =>
  [...strip.querySelectorAll<HTMLElement>("[data-glide]")].map(
    (each) => `${each.dataset.name ?? ""} ${each.dataset.glide ?? ""}`,
  );

beforeEach(async () => {
  runs = fakeMotion();
  strip = document.createElement("nav");
  for (const [name, place] of Object.entries(PLACES)) {
    const link = document.createElement("a");
    link.dataset.name = name;
    link.getBoundingClientRect = () => place;
    strip.append(link);
  }
  document.body.append(strip);
  await pick("first");
  end = watchGlide(strip, "aria-current", "page");
});

afterEach(() => {
  end();
  strip.remove();
});

describe("the highlight of a strip", () => {
  it("sets off where the last entry had it, and ends where the picked one stands", async () => {
    const spring = tokenSpring();
    await pick("third");
    expect(onItsWay()).toEqual(["third on"]);
    // Only the first keyframe: the end is the entry's own box.
    expect(runs.map((run) => run.first)).toEqual([
      { translate: "-180px -40px", offset: 0 },
      { width: "60px", height: "36px", offset: 0 },
    ]);
    for (const run of runs) {
      expect(run.entry).toBe(entry("third"));
      expect(run.options).toEqual({
        pseudoElement: "::before",
        duration: spring.ms,
        easing: spring.css,
      });
    }
  });

  it("is on the entry before it is asked to move: a browser moves only what is there", async () => {
    const seen: (string | undefined)[] = [];
    const animate = Element.prototype.animate.bind(entry("second"));
    entry("second").animate = (...asked) => {
      seen.push(entry("second").dataset.glide);
      return animate(...asked);
    };
    await pick("second");
    expect(seen).toEqual(["on", "on"]);
  });

  it("gives the entry its own look again at the end", async () => {
    await pick("second");
    must(runs[0]).finish();
    expect(onItsWay()).toEqual([]);
    expect(runs.map((run) => run.cancelled)).toEqual([true, true]);
  });

  it("sets off again from where it is, when another entry is picked on the way", async () => {
    await pick("third");
    // A quarter of the way from the first entry to the third.
    must(runs[0]).progress = 0.25;
    await pick("second");
    expect(onItsWay()).toEqual(["second on"]);
    expect(runs.slice(0, 2).map((run) => run.cancelled)).toEqual([true, true]);
    expect(runs.slice(2).map((run) => run.first)).toEqual([
      { translate: "-25px 10px", offset: 0 },
      { width: "62.5px", height: "37px", offset: 0 },
    ]);
    // What the first way still has to say changes nothing on the second.
    must(runs[0]).finish();
    expect(onItsWay()).toEqual(["second on"]);
    must(runs[2]).finish();
    expect(onItsWay()).toEqual([]);
  });

  it("sets off from the entry itself once it has arrived there", async () => {
    await pick("third");
    must(runs[0]).finish();
    await pick("first");
    expect(must(runs[2]).first).toEqual({
      translate: "180px 40px",
      offset: 0,
    });
  });

  it("sets off from the entry itself in the moment it arrives, before the browser has said so", async () => {
    await pick("third");
    for (const run of runs) run.progress = null;
    await pick("first");
    expect(runs.slice(2).map((run) => run.first)).toEqual([
      { translate: "180px 40px", offset: 0 },
      { width: "70px", height: "40px", offset: 0 },
    ]);
  });

  it("follows the marks the strip uses, and only those", async () => {
    end();
    end = watchGlide(strip, "data-state", "active");
    await pick("second");
    entry("second").dataset.state = "active";
    await heard();
    entry("second").dataset.state = "inactive";
    entry("third").dataset.state = "active";
    await heard();
    // Another mark of an entry that says the same word is not theirs.
    entry("second").dataset.mode = "active";
    entry("second").dataset.mode = "quiet";
    await heard();
    expect(runs.map((run) => run.entry)).toEqual([
      entry("third"),
      entry("third"),
    ]);
  });
});

describe("the highlight of a strip changes its place at once", () => {
  afterEach(() => {
    expect(runs).toEqual([]);
    expect(onItsWay()).toEqual([]);
  });

  it("where a person asked for less motion", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(prefers-reduced-motion: reduce)",
    }));
    await pick("third");
  });

  it("in a browser that has no animations", async () => {
    Reflect.deleteProperty(Element.prototype, "animate");
    await pick("third");
  });

  it("when no entry is current any more, and when the first one is picked after that", async () => {
    await pick(null);
    await pick("second");
  });

  it("when the entry that is current says so again", async () => {
    entry("first").setAttribute("aria-current", "page");
    await heard();
  });

  it.each([
    ["left", "first"],
    ["picked", "third"],
  ] as const)("when the entry that is %s is not drawn", async (_, hidden) => {
    entry(hidden).getBoundingClientRect = () => new DOMRect();
    await pick("third");
  });
});

describe("the end of the watch", () => {
  it("leaves every entry as it was, also on the way", async () => {
    expect(strip).toHaveAttribute("data-glides");
    await pick("second");
    end();
    expect(onItsWay()).toEqual([]);
    expect(runs.map((run) => run.cancelled)).toEqual([true, true]);
    expect(strip).not.toHaveAttribute("data-glides");
    await pick("third");
    expect(runs).toHaveLength(2);
  });
});
