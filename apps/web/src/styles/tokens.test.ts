import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { must } from "@/test/must";
import {
  contrast,
  describeColour,
  flatten,
  parseColor,
  surface,
  worstGround,
  type Rgba,
  type Tokens,
} from "./contrast";

const dir = import.meta.dirname;
const src = path.join(dir, "..");
const read = (file: string) => readFileSync(path.join(dir, file), "utf8");
const tokens = read("tokens.css");
const theme = read("index.css");

/** The custom properties declared in one selector's block. */
function block(css: string, selector: string): Tokens {
  const start = css.indexOf(`\n${selector} {`);
  expect(start, `${selector} is declared`).toBeGreaterThanOrEqual(0);
  const body = css.slice(start, css.indexOf("\n}", start + 1));
  const out: Tokens = {};
  for (const m of body.matchAll(/--([\w-]+):\s*([^;]+);/g)) {
    out[must(m[1])] = must(m[2]).replace(/\s+/g, " ").trim();
  }
  return out;
}

function walk(folder: string): string[] {
  return readdirSync(folder).flatMap((name) => {
    const full = path.join(folder, name);
    if (statSync(full).isDirectory()) return walk(full);
    return /\.(tsx?|css)$/.test(name) ? [full] : [];
  });
}

const SCHEMES = ["light", "dark"] as const;
const light = block(tokens, ":root");
const darkOnly = block(tokens, ".dark");
const dark = { ...light, ...darkOnly };
const of = (scheme: (typeof SCHEMES)[number]) =>
  scheme === "light" ? light : dark;

const STATUS = ["success", "warning", "destructive", "info"] as const;
const SURFACES = [
  "card",
  "panel",
  "panel-strong",
  "popover",
  "muted",
  "secondary",
];

/**
 * Every text colour with every surface it is drawn on. The ground is one plain
 * colour (ADR 0114), so the quieter text, a link and a status may stand on it
 * with no card under them, as Home's timeline does.
 */
function textPairs(): [string, string[]][] {
  const pairs: [string, string[]][] = [];
  for (const s of ["background", ...SURFACES]) {
    pairs.push(["foreground", [s]]);
    pairs.push(["muted-foreground", [s]]);
  }
  for (const s of [
    "background",
    "card",
    "panel-strong",
    "popover",
    "secondary",
  ]) {
    pairs.push(["faint-foreground", [s]]);
  }
  for (const s of ["background", "card"]) pairs.push(["ring", [s]]);
  // A table row is drawn selected or hovered over the work panel, and the
  // stage rail's second line and the small print sit on it in the faint tier.
  pairs.push(["faint-foreground", ["accent", "panel-strong"]]);
  pairs.push(["faint-foreground", ["dx-hover-bg", "panel-strong"]]);
  // Words in the accent, a link above all, stand anywhere: on the ground, on
  // a surface, and there on the light of the pointer and on the accent of a
  // chosen row. On the dots of an empty state stand its muted words.
  for (const s of ["background", ...SURFACES]) {
    pairs.push(["accent-foreground", [s]]);
    pairs.push(["accent-foreground", ["dx-hover-bg", s]]);
    pairs.push(["accent-foreground", ["accent", s]]);
    pairs.push(["muted-foreground", ["border-strong", s]]);
  }
  pairs.push(["primary-foreground", ["primary"]]);
  pairs.push(["avatar-foreground", ["avatar-fill"]]);
  pairs.push(["destructive-foreground", ["destructive"]]);
  pairs.push(["sidebar-foreground", ["panel"]]);
  pairs.push(["sidebar-accent-foreground", ["sidebar-accent", "panel"]]);
  for (const status of STATUS) {
    pairs.push([status, [`${status}-surface`]]);
    pairs.push([status, ["card"]]);
    pairs.push([status, ["background"]]);
  }
  // The Checks count on an order's tab strip and the rule lines of a document
  // are drawn in these two on the work panel, which a card does not stand for.
  pairs.push(["warning", ["panel-strong"]]);
  pairs.push(["destructive", ["panel-strong"]]);
  return pairs;
}

describe.each(SCHEMES)("%s scheme", (scheme) => {
  const t = of(scheme);
  const colour = (name: string): Rgba => parseColor(must(t[name]));

  it("keeps every text colour at 4.5:1 on every surface it sits on", () => {
    const failures: string[] = [];
    for (const [text, chain] of textPairs()) {
      const under = surface(t, chain);
      const ratio = contrast(flatten(colour(text), under), under);
      if (ratio < 4.5) {
        failures.push(
          `${text} on ${chain.join(" over ")}: ${ratio.toFixed(2)}`,
        );
      }
    }
    expect(failures).toEqual([]);
  });

  it("draws a control that cannot be used as off: a neutral fill, and a label at 3:1 that is dimmer than any label that can be pressed", () => {
    // #638: a half-opaque bright teal on the navy ground still looked ready to
    // press. Chroma (the spread of the channels) says how colourful a colour
    // is; the disabled pair keeps under a third of the primary's.
    const chroma = (c: Rgba) =>
      (Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b)) / 255;
    const fill = colour("disabled");
    const label = colour("disabled-foreground");
    const ratio = contrast(label, fill);
    expect(ratio).toBeGreaterThanOrEqual(3);
    for (const [text, ground] of [
      ["primary-foreground", "primary"],
      ["destructive-foreground", "destructive"],
      ["secondary-foreground", "secondary"],
      ["foreground", "card"],
    ] as const) {
      const pressable = contrast(colour(text), surface(t, [ground]));
      expect(ratio, `${text} on ${ground}`).toBeLessThan(
        Math.min(pressable, 4.5),
      );
    }
    const vivid = chroma(colour("primary"));
    expect(chroma(fill)).toBeLessThan(vivid / 3);
    expect(chroma(label)).toBeLessThan(vivid / 3);
    // The button keeps a shape on every surface it is put on.
    for (const s of [
      "background",
      "card",
      "panel",
      "panel-strong",
      "popover",
    ]) {
      expect(contrast(fill, surface(t, [s])), s).toBeGreaterThanOrEqual(1.05);
    }
  });

  it("keeps the muted text, and the faint text on the work panel, readable under the pointer light and a hover fill", () => {
    // SpotlightCard lights the card under the pointer with the ring colour at
    // its intensity (0.1 on a KPI tile), and a row takes the hover fill over the
    // card. Both lower a text's contrast, which no still pair above measures. A
    // tile that is lit draws its label in the muted tier; the work panel holds
    // the faint tier too, under a light of 8%.
    const lit = (strength: number, base: string) =>
      flatten({ ...colour("ring"), a: strength }, surface(t, [base]));
    const cases: [string, string, Rgba][] = [
      ["muted-foreground", "ring at 10% over card", lit(0.1, "card")],
      ["muted-foreground", "ring at 8% over card", lit(0.08, "card")],
      [
        "muted-foreground",
        "dx-hover-bg over card",
        surface(t, ["dx-hover-bg", "card"]),
      ],
      [
        "muted-foreground",
        "ring at 8% over panel-strong",
        lit(0.08, "panel-strong"),
      ],
      [
        "faint-foreground",
        "ring at 8% over panel-strong",
        lit(0.08, "panel-strong"),
      ],
    ];
    const failures: string[] = [];
    for (const [text, what, under] of cases) {
      const ratio = contrast(flatten(colour(text), under), under);
      if (ratio < 4.5) failures.push(`${text} on ${what}: ${ratio.toFixed(2)}`);
    }
    expect(failures).toEqual([]);
  });

  it.each([
    ["the row under the pointer", "dx-hover-solid", "dx-hover-bg"],
    ["a chosen row", "dx-selected-solid", "accent"],
  ])(
    "gives the cell that stays in place the colour of the rest of %s",
    (_row, solid, light) => {
      const { r, g, b } = surface(t, [light, "panel-strong"]);
      expect(colour(solid)).toEqual({
        r: Math.round(r),
        g: Math.round(g),
        b: Math.round(b),
        a: 1,
      });
    },
  );

  it("keeps the work panel opaque enough for table text", () => {
    // A card that holds a table or a form takes --dx-card-work-bg.
    expect(t["dx-card-work-bg"]).toBe("var(--panel-strong)");
    const under = flatten(colour("panel-strong"), worstGround(t));
    for (const text of ["foreground", "muted-foreground", "faint-foreground"]) {
      expect(
        contrast(colour(text), under),
        `${text} on the work panel`,
      ).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("keeps the focus ring at 3:1 on the page and on a card", () => {
    for (const s of ["background", "card"] as const) {
      expect(contrast(colour("ring"), surface(t, [s]))).toBeGreaterThanOrEqual(
        3,
      );
    }
  });

  it("draws a person's circle to be seen: a ring at 3:1 and a fill that stands out, on everything it lies on", () => {
    // #725: the circle was the accent at 6%, a hair off the white card.
    for (const chain of [
      ["background"],
      ["card"],
      ["popover"],
      ["panel"],
      ["dx-hover-bg", "panel"],
    ]) {
      const under = surface(t, chain);
      const where = chain.join(" over ");
      expect(contrast(colour("avatar-ring"), under), where).toBeGreaterThan(3);
      expect(contrast(colour("avatar-fill"), under), where).toBeGreaterThan(
        1.5,
      );
    }
  });

  it("keeps gradient words at 3:1 against the ground along their whole length", () => {
    // Only large words carry the gradient: the end of the sign-in headline and
    // GradientText. A page's title is plain ink.
    const from = colour("dx-title-from");
    const to = colour("dx-title-to");
    const ground = worstGround(t);
    for (let i = 0; i <= 10; i += 1) {
      const k = i / 10;
      const here = {
        r: from.r + (to.r - from.r) * k,
        g: from.g + (to.g - from.g) * k,
        b: from.b + (to.b - from.b) * k,
        a: 1,
      };
      expect(
        contrast(here, ground),
        `at ${String(i * 10)}%`,
      ).toBeGreaterThanOrEqual(3);
    }
  });

  it("is calm: a plain ground, opaque cards with a thin edge, no blur, no sheen and no glow", () => {
    expect(t["ground-image"]).toBe("none");
    expect(worstGround(t)).toEqual(colour("background"));
    for (const name of ["background", "card", "panel", "panel-strong"]) {
      expect(colour(name).a, name).toBe(1);
    }
    for (const name of [
      "panel-filter",
      "dx-card-filter",
      "dx-card-sheen",
      "dx-current-image",
    ]) {
      expect(t[name], name).toBe("none");
    }
    expect(t["dx-card-border"]).toBe("1px solid var(--border)");
    // It stands in lists of shadows, where "none" would void the whole list.
    expect(t.glow).toBe("0 0 0 transparent");
    expect(t["dx-current-shadow"]).toMatch(/^inset 0 0 0 1px rgb\([^)]*\)$/);
  });

  it("keeps the corners of a card, a control and the current entry", () => {
    expect(t["radius-card"]).toBe("16px");
    expect(t["radius-control"]).toBe("12px");
    expect(t["dx-entry-radius"]).toBe("999px");
  });

  it("still tells a card from the ground", () => {
    const edge = flatten(colour("border"), colour("card"));
    expect(contrast(edge, colour("background"))).toBeGreaterThan(1.1);
    expect(contrast(colour("card"), colour("background"))).toBeGreaterThan(
      1.04,
    );
  });

  it("keeps the motion between 150 and 250 ms", () => {
    for (const name of ["motion-fast", "motion-base", "motion-slow"]) {
      const ms = Number.parseFloat(must(t[name]));
      expect(ms, name).toBeGreaterThanOrEqual(150);
      expect(ms, name).toBeLessThanOrEqual(250);
    }
  });
});

/**
 * The tokens as a production build writes them. It shortens a translucent
 * colour: `rgb(9 34 57 / 0.1)` leaves the build as `#0922391a`.
 */
function asBuilt(t: Tokens): Tokens {
  const pair = (n: number) => n.toString(16).padStart(2, "0");
  const shorten = (value: string) =>
    value.replace(
      /rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\)/g,
      (_match, r: string, g: string, b: string, a: string) =>
        `#${[r, g, b].map((v) => pair(Number(v))).join("")}${pair(Math.round(Number(a) * 255))}`,
    );
  return Object.fromEntries(
    Object.entries(t).map(([name, value]) => [name, shorten(value)]),
  );
}

describe("the tokens in a production build (#695)", () => {
  it.each(SCHEMES)(
    "gives every text of the %s scheme the contrast it has in the source",
    (scheme) => {
      const source = of(scheme);
      const built = asBuilt(source);
      // The kit sheet reads the tokens from the built page. If nothing were
      // shortened here, the comparison below would prove nothing.
      expect(built.accent).toMatch(/^#[\da-f]{8}$/);
      expect(built["dx-hover-bg"]).toMatch(/^#[\da-f]{8}$/);
      for (const [text, chain] of textPairs()) {
        const ratio = (t: Tokens) => {
          const under = surface(t, chain);
          return contrast(flatten(parseColor(must(t[text])), under), under);
        };
        const from = ratio(source);
        // An alpha is kept in 255 steps, so the last digits may differ.
        expect(
          Math.abs(ratio(built) - from) / from,
          `${text} on ${chain.join(" over ")}`,
        ).toBeLessThan(0.01);
      }
    },
  );

  it("reads the short forms with their transparency, and still refuses what is no colour", () => {
    expect(parseColor("#fff3")).toEqual({ r: 255, g: 255, b: 255, a: 0.2 });
    expect(parseColor("#0E7C8680")).toMatchObject({ r: 14, g: 124, b: 134 });
    expect(parseColor("#0E7C8680").a).toBeCloseTo(0.5, 2);
    expect(parseColor("#0e7c86").a).toBe(1);
    expect(describeColour("#ffffffdb")).toBe("#ffffff at 86%");
    for (const wrong of ["#ff", "#fffff", "#fffffff", "#fffffffff", "teal"]) {
      expect(() => parseColor(wrong), wrong).toThrow("Not a colour");
    }
  });
});

describe("the values of the design", () => {
  it("holds the dark scheme", () => {
    expect(dark.background).toBe("#06162b");
    expect(dark.card).toBe("#0b1e33");
    expect(dark.panel).toBe("#0b1e33");
    expect(dark.foreground).toBe("#f1fbfb");
    expect(dark["muted-foreground"]).toBe("#b3ccd1");
    expect(dark["faint-foreground"]).toBe("#8faab2");
    expect(dark.primary).toBe("#2ee6d6");
    expect(dark["primary-foreground"]).toBe("#04121c");
  });

  it("holds the light scheme", () => {
    expect(light.background).toBe("#f7f9fb");
    expect(light.card).toBe("#ffffff");
    expect(light.panel).toBe("#ffffff");
    expect(light.primary).toBe("#0e7c86");
    expect(light["accent-foreground"]).toBe("#0b7480");
    expect(light["motion-base"]).toBe("220ms");
    expect(light["spring-stiffness"]).toBe("260");
    expect(light["spring-damping"]).toBe("28");
    expect(light["spring-pop-stiffness"]).toBe("400");
    expect(light["spring-pop-damping"]).toBe("28");
  });

  it("has a dark value for every colour", () => {
    // A colour is written as hex or rgb(); the rest (radii, blur, motion)
    // is shared by both schemes.
    const colours = Object.entries(light).filter(([, value]) =>
      /^(#|rgb)/.test(value),
    );
    expect(colours.length).toBeGreaterThan(30);
    for (const [name] of colours) {
      expect(Object.keys(darkOnly), name).toContain(name);
    }
  });

  it("defines every structure variable the styles read", () => {
    const wanted = new Set<string>();
    for (const file of walk(src).filter((f) => f.endsWith(".css"))) {
      for (const m of readFileSync(file, "utf8").matchAll(
        /var\(--(dx-[\w-]+)(?!-h\b)/g,
      )) {
        wanted.add(must(m[1]));
      }
    }
    expect(wanted.size).toBeGreaterThan(10);
    expect([...wanted].filter((n) => light[n] === undefined)).toEqual([]);
  });

  it("puts every spacing token on the 8-pt grid", () => {
    const spaces = Object.entries(light).filter(([name]) =>
      name.startsWith("space-"),
    );
    expect(spaces.length).toBeGreaterThan(0);
    for (const [name, value] of spaces) {
      expect((parseFloat(value) * 16) % 8, name).toBe(0);
    }
  });

  it("sets the page rhythm on the 8-pt grid: card padding, head gap, stack and grid gap", () => {
    // Each is one of the --space-* tokens, so it is on the grid by being one.
    const px = (name: string) => {
      const value = must(light[name]);
      const ref = /^var\(--(space-\d+)\)$/.exec(value);
      const size = ref ? light[must(ref[1])] : value;
      return parseFloat(must(size)) * 16;
    };
    expect(px("dx-card-pad")).toBe(24);
    expect(px("dx-head-gap")).toBe(24);
    expect(px("dx-stack")).toBe(32);
    expect(px("dx-grid-gap")).toBe(24);
    for (const name of [
      "dx-card-pad",
      "dx-head-gap",
      "dx-stack",
      "dx-grid-gap",
    ]) {
      expect(px(name) % 8, name).toBe(0);
    }
  });

  it("defines radius and an ease-out curve", () => {
    expect(light.radius).toBeDefined();
    expect(light["ease-out"]).toContain("cubic-bezier");
  });
});

describe("words in the accent", () => {
  it("take the ink made for a tinted ground: the fill's own teal is too pale there", () => {
    expect(theme).toMatch(/--text-color-primary: var\(--accent-foreground\);/);
    const lit = surface(light, ["dx-hover-bg", "card"]);
    expect(contrast(parseColor(must(light.primary)), lit)).toBeLessThan(4.5);
  });

  it("are never written in the fill's teal by a style sheet", () => {
    const found = walk(src)
      .filter((file) => file.endsWith(".css"))
      .filter((file) =>
        /[^-]color:\s*var\(--primary\)/.test(readFileSync(file, "utf8")),
      )
      .map((file) => path.relative(src, file));
    expect(found).toEqual([]);
  });
});

describe("the type scale", () => {
  const SIZES = [12, 14, 16, 18, 20, 28, 32];

  it("has exactly seven sizes: 12, 14, 16, 18, 20, 28 and 32 px", () => {
    const sizes = Object.entries(light)
      .filter(([name]) => name.startsWith("type-"))
      .map(([name, value]) => [Number(name.slice(5)), parseFloat(value) * 16]);
    expect(sizes.map(([name]) => name)).toEqual(SIZES);
    for (const [name, px] of sizes) expect(px).toBe(name);
  });

  it("gives Tailwind's text-* the same seven and no others", () => {
    const names = [...theme.matchAll(/--text-(\w+):\s*var\(--type-(\d+)\);/g)];
    expect(names.map((m) => Number(m[2]))).toEqual(SIZES);
    // Nothing in the theme declares a size of its own.
    expect([...theme.matchAll(/--text-\w+:\s*[\d.]+rem;/g)]).toEqual([]);
  });

  it("is the scale of the fs-* classes too", () => {
    const classes = [
      ...read("type.css").matchAll(
        /\.fs-(\d+)\s*\{\s*font-size: var\(--type-(\d+)\)/g,
      ),
    ];
    expect(classes.map((m) => Number(m[1]))).toEqual(SIZES);
    for (const m of classes) expect(m[1]).toBe(m[2]);
  });

  /** Files whose own area owns a size outside the scale. They are named, not hidden. */
  const NOT_OURS = new Set<string>();

  it("is the only scale anywhere in the app's styles and components", () => {
    const stray: string[] = [];
    for (const file of walk(src)) {
      const rel = path.relative(src, file).replaceAll("\\", "/");
      if (/\.test\.|printForm|printDocument/.test(rel) || NOT_OURS.has(rel)) {
        continue;
      }
      const text = readFileSync(file, "utf8");
      for (const m of text.matchAll(/\btext-\[\d[^\]]*\]/g)) {
        stray.push(`${rel}: ${m[0]}`);
      }
      for (const m of text.matchAll(/font-size:\s*([\d.]+)(px|rem)\b/g)) {
        const px = Number(m[1]) * (m[2] === "rem" ? 16 : 1);
        if (!SIZES.includes(px)) {
          stray.push(`${rel}: font-size ${must(m[1])}${must(m[2])}`);
        }
      }
      for (const m of text.matchAll(/\bfs-(\d+)\b/g)) {
        if (!SIZES.includes(Number(m[1]))) stray.push(`${rel}: ${m[0]}`);
      }
    }
    expect(stray).toEqual([]);
  });
});

describe("one design", () => {
  it("has no data-direction anywhere", () => {
    const found: string[] = [];
    for (const file of walk(src)) {
      if (file === import.meta.filename) continue;
      if (
        /data-direction|dataset\.direction/.test(readFileSync(file, "utf8"))
      ) {
        found.push(path.relative(src, file));
      }
    }
    expect(found).toEqual([]);
    expect(
      readFileSync(path.join(src, "..", "index.html"), "utf8"),
    ).not.toContain("data-direction");
  });

  it("switches page-change animation off under reduced motion", () => {
    expect(read("motion.css")).toMatch(
      /prefers-reduced-motion: reduce[\s\S]*view-transition-new/,
    );
    expect(read("motion.css")).toContain("::view-transition-new(.dx-page)");
  });
});

describe("the colour maths", () => {
  it("is 21:1 for black on white and 1:1 for equal colours", () => {
    const black = parseColor("#000000");
    const white = parseColor("#ffffff");
    expect(contrast(black, white)).toBeCloseTo(21, 5);
    expect(contrast(parseColor("#777777"), parseColor("#777777"))).toBeCloseTo(
      1,
      5,
    );
  });

  it("fails a pair that is too pale", () => {
    expect(contrast(parseColor("#999999"), parseColor("#ffffff"))).toBeLessThan(
      4.5,
    );
  });

  it("measures the worst ground by sampling, not by stacking every layer", () => {
    const t = {
      background: "#000000",
      "ground-image":
        "radial-gradient(40% 40% at 0% 0%, #ffffff, transparent 100%), radial-gradient(40% 40% at 100% 100%, #ffffff, transparent 100%)",
    };
    // Two white blooms in opposite corners never overlap, so the brightest
    // point is one bloom at full strength, not two stacked.
    expect(worstGround(t).r).toBeGreaterThan(250);
    expect(worstGround({ ...t, "ground-image": "none" }).r).toBe(0);
    // A bloom only in the top left corner is still found, whichever end of the
    // window the sampler finishes at.
    const corner = {
      background: "#000000",
      "ground-image":
        "radial-gradient(30% 30% at 0% 0%, #ffffff, transparent 100%)",
    };
    expect(worstGround(corner).r).toBeGreaterThan(250);
    // On a light ground the worst point is the darkest one.
    const pale = {
      background: "#ffffff",
      "ground-image":
        "radial-gradient(30% 30% at 0% 0%, #000000, transparent 100%)",
    };
    expect(worstGround(pale).r).toBeLessThan(5);
  });
});
