import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import fontkit from "@pdf-lib/fontkit";

/** The five faces a layout may use: Geist for the sans looks, PT Serif for the letter. */
export type FontId = "sans" | "sansBold" | "mono" | "serif" | "serifBold";

const FILES: Readonly<Record<FontId, string>> = {
  sans: "Geist-Regular.ttf",
  sansBold: "Geist-SemiBold.ttf",
  mono: "GeistMono-Regular.ttf",
  serif: "PTSerif-Regular.ttf",
  serifBold: "PTSerif-Bold.ttf",
};

export type Face = ReturnType<typeof fontkit.create>;

export interface LoadedFont {
  readonly id: FontId;
  /** The file's bytes, which the PDF embeds as a subset. */
  readonly bytes: Uint8Array;
  readonly face: Face;
}

const cache = new Map<FontId, LoadedFont>();

/** The characters that are a ligature on their own, such as U+FB01 for "fi". */
const isLigature = (character: number) =>
  character >= 0xfb00 && character <= 0xfb06;

/**
 * Meets every character of a face once, lowest first. fontkit keeps a glyph
 * with the characters it was first asked for, and the outline of a colon asks
 * for its dots with none: a full stop met that way first is drawn, and a reader
 * can neither copy nor search it. So what one paper drew would change the next.
 * A ligature is left for the text: there it is two letters, as a reader copies it.
 */
function meetCharacters(face: Face): Face {
  const characters = face.characterSet.filter((c) => !isLigature(c));
  for (const character of characters.sort((a, b) => a - b)) {
    face.glyphForCodePoint(character);
  }
  return face;
}

/** More than the papers of a month say. A full store starts anew, so a process that runs for weeks stays small. */
const LAYOUTS_KEPT = 5_000;

/**
 * Papers say much the same: headings, terms, the seller's address. So the
 * layout of a string is worked out once for each face, and after that only read.
 */
function keepLayouts(face: Face): Face {
  const layout = face.layout.bind(face);
  const kept = new Map<string, ReturnType<Face["layout"]>>();
  face.layout = (text, ...options) => {
    if (options.some((option) => option !== undefined))
      return layout(text, ...options);
    const known = kept.get(text);
    if (known) return known;
    if (kept.size >= LAYOUTS_KEPT) kept.clear();
    const run = layout(text);
    kept.set(text, run);
    return run;
  };
  return face;
}

/** Fonts ship in the package, so a render never depends on what the machine has installed. */
export function loadFont(id: FontId): LoadedFont {
  let loaded = cache.get(id);
  if (!loaded) {
    const path = fileURLToPath(
      new URL(`../fonts/${FILES[id]}`, import.meta.url),
    );
    const bytes = new Uint8Array(readFileSync(path));
    const face = keepLayouts(meetCharacters(fontkit.create(bytes)));
    loaded = { id, bytes, face };
    cache.set(id, loaded);
  }
  return loaded;
}

/** The parsed face of these bytes. Parsing one takes longer than drawing a page with it. */
export function faceOf(bytes: Uint8Array): Face {
  for (const loaded of cache.values()) {
    if (loaded.bytes === bytes) return loaded.face;
  }
  return fontkit.create(bytes);
}

/**
 * The glyphs of a string and where each one starts, in ems. Advances only: the
 * PDF writer places glyphs the same way (no kerning), so what is measured here
 * is what lands on the page.
 */
export function layoutText(id: FontId, text: string) {
  const { face } = loadFont(id);
  const { glyphs } = face.layout(text);
  let advance = 0;
  const placed = glyphs.map((glyph) => {
    const at = advance;
    advance += glyph.advanceWidth / face.unitsPerEm;
    return { glyph, at };
  });
  return { placed, advance };
}

/**
 * A text as the font can draw it. The words of a synthetic paper are ours, but
 * an audit pack's index prints what people typed and what a page said: a
 * character that the font lacks becomes a question mark, where the PDF would
 * otherwise hold an empty box that nobody can search for, and a control
 * character becomes a blank.
 */
export function drawable(id: FontId, text: string): string {
  const { face } = loadFont(id);
  return Array.from(text.normalize("NFC"), (character) => {
    if (/^[\s\p{C}]$/u.test(character)) return " ";
    return face.hasGlyphForCodePoint(character.codePointAt(0) ?? 0)
      ? character
      : "?";
  }).join("");
}

/** The width of a string in points. */
export function textWidth(id: FontId, text: string, size: number): number {
  return layoutText(id, text).advance * size;
}

export interface InkExtent {
  /** Points the ink rises above the baseline, and falls below it. */
  rise: number;
  fall: number;
}

/** The ink's height from the glyph outlines, so a box can sit tight around the text. */
export function inkExtent(id: FontId, text: string, size: number): InkExtent {
  const { face } = loadFont(id);
  const { placed } = layoutText(id, text);
  const scale = size / face.unitsPerEm;
  let top = 0;
  let bottom = 0;
  for (const { glyph } of placed) {
    const box = glyph.bbox;
    if (glyph.advanceWidth === 0 || box.maxY === box.minY) continue;
    top = Math.max(top, box.maxY);
    bottom = Math.min(bottom, box.minY);
  }
  return { rise: top * scale, fall: -bottom * scale };
}
