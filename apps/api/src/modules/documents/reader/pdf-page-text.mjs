// The text of one page, with what pdf.js does not put on a text item: the fill
// colour and the render mode it was painted in, and the shapes painted on the
// page around it (pdf-page-paint.mjs). Run inside the reader's child
// process, which hands the result back as plain data. The indexer and the
// hidden-text rules are TypeScript in the API; this file only gathers facts.

import { watchImages } from "./pdf-image-watch.mjs";
import { walkPaint } from "./pdf-page-paint.mjs";

/** A refusal raised while reading, with the code the job stores. */
export class ReadRefusal extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

/**
 * The most steps one page may spend looking for its characters among the
 * painted ones. Not a window: glyphs that pdf.js drops from the text (outside
 * the crop box) sit in the painted list, and a fixed window let a long run of
 * them push the next item out of reach and turn the colour check off.
 */
const MAX_SEARCH_STEPS = 2_000_000;

/** What is known of an item's paint when its characters were not found: nothing, and it says so. */
const UNMATCHED = {
  fill: null,
  fills: [],
  invisible: false,
  unmatched: true,
  firstSeq: null,
  lastSeq: null,
  glyphStretch: 1,
  glyphStep: null,
};

/**
 * The characters of a text, in the one form both sides are compared in. NFKD
 * and not NFKC: pdf.js composes a base letter with its mark ("e" and an acute
 * accent, or a half-width kana and its voicing mark) into one character, while
 * the glyphs are painted one by one, and composed text never matches them.
 */
const lettersOf = (text) =>
  [...text.normalize("NFKD")].filter((c) => !/\s/.test(c));

/**
 * Text that bidi runs right to left. Chromium paints such a word glyph by
 * glyph in visual order, which is the reverse of the order pdf.js reports, and
 * digits or Latin inside the line keep their own direction, so no single
 * order fits: the item is matched as a set of characters instead.
 */
const RTL_LETTERS = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/u;
const isRightToLeft = (item) =>
  item.dir === "rtl" || RTL_LETTERS.test(item.str);

/**
 * Finds an item's characters in the painted ones from `from` on, in order, and
 * returns their indexes, or null when one is missing. Characters that are not
 * found are skipped, as the search always has: glyphs that pdf.js drops sit
 * between them.
 */
function findInOrder(chars, painted, from, budget) {
  const found = [];
  let at = from;
  for (const ch of chars) {
    let hit = -1;
    for (
      let k = at;
      k < painted.length && budget.steps < MAX_SEARCH_STEPS;
      k += 1
    ) {
      budget.steps += 1;
      if (painted[k].ch === ch) {
        hit = k;
        break;
      }
    }
    if (hit === -1) continue;
    found.push(hit);
    at = hit + 1;
  }
  return found.length === chars.length ? found : null;
}

/**
 * The same, in any order within one run: the run starts at the first painted
 * glyph that is one of the item's characters and ends when each has been
 * taken once. Glyphs of other characters inside the run are skipped, which is
 * all that the ordered search allows too, so a character that is not painted
 * after the start still leaves the item unmatched.
 */
function findAsRun(chars, painted, from, budget) {
  const wanted = new Map();
  for (const ch of chars) wanted.set(ch, (wanted.get(ch) ?? 0) + 1);
  const found = [];
  for (
    let k = from;
    k < painted.length && budget.steps < MAX_SEARCH_STEPS;
    k += 1
  ) {
    budget.steps += 1;
    const left = wanted.get(painted[k].ch) ?? 0;
    if (left === 0) continue;
    wanted.set(painted[k].ch, left - 1);
    found.push(k);
    if (found.length === chars.length) return found;
  }
  return null;
}

/**
 * Lines up the text items (in the order pdf.js gives them, which is painting
 * order) with the painted characters, and says for each item the colours of its
 * characters: `fill` when they all share one, else null, and `fills` the
 * distinct colours seen, because pdf.js joins adjacent shows in one font into
 * one item even when the colour changes between them. `invisible` is true when
 * any character was painted in an invisible render mode. An item whose
 * characters cannot all be found is `unmatched`: its colour is not known, and
 * the rules treat that as a reason to flag it, not as a clean bill. An item
 * that is not found leaves the search position where it was, so that one
 * unreadable item does not push every item after it out of reach.
 */
function paintOfItems(items, painted) {
  let at = 0;
  const budget = { steps: 0 };
  return items.map((item) => {
    const chars = lettersOf(item.str);
    if (chars.length === 0) {
      return {
        fill: null,
        fills: [],
        invisible: false,
        unmatched: false,
        firstSeq: null,
        lastSeq: null,
        glyphStretch: 1,
        glyphStep: null,
      };
    }
    const find = isRightToLeft(item) ? findAsRun : findInOrder;
    const indexes = find(chars, painted, at, budget);
    if (indexes === null) return UNMATCHED;
    at = indexes[indexes.length - 1] + 1;
    const seen = indexes.map((k) => painted[k]);
    // Folded one by one: an item may hold as many characters as the file allows,
    // and spreading them into Math.max would overflow the stack.
    let stretch = 1;
    let step = null;
    for (const p of seen) {
      if (p.stretch !== null && p.stretch > stretch) stretch = p.stretch;
      if (p.step !== null && (step === null || p.step < step)) step = p.step;
    }
    const fills = [...new Set(seen.map((p) => p.fill))];
    const seq = { first: seen[0].seq, last: seen[0].seq };
    for (const p of seen) {
      if (p.seq < seq.first) seq.first = p.seq;
      if (p.seq > seq.last) seq.last = p.seq;
    }
    return {
      fill: fills.length === 1 ? fills[0] : null,
      fills: fills.filter((fill) => fill !== null),
      invisible: seen.some((p) => p.invisible),
      unmatched: false,
      // The ends in painting order: a run found in any order has them anywhere.
      firstSeq: seq.first,
      lastSeq: seq.last,
      // pdf.js joins a squeezed piece into the plain text before it when it
      // starts close behind, and the item's own scale then reads as plain: the
      // glyphs are the only place left where the squeeze shows.
      glyphStretch: stretch,
      glyphStep: step,
    };
  });
}

/** The operators that put a picture on the page. A solid-colour mask is a filled box, not a picture. */
function imagesPainted(operatorList, OPS) {
  const imageOps = new Set([
    OPS.paintImageXObject,
    OPS.paintInlineImageXObject,
    OPS.paintImageMaskXObject,
    OPS.paintImageXObjectRepeat,
    OPS.paintImageMaskXObjectRepeat,
    OPS.paintInlineImageXObjectGroup,
    OPS.paintImageMaskXObjectGroup,
  ]);
  let count = 0;
  for (const op of operatorList.fnArray) if (imageOps.has(op)) count += 1;
  return count;
}

/**
 * @param {import("pdfjs-dist").PDFDocumentProxy} pdf
 * @param {number} pageNo
 * @param {{ maxItemsPerPage: number, maxChars: number }} caps
 * @param {{ chars: number }} used characters counted so far in the document
 * @param {typeof import("pdfjs-dist").OPS} OPS
 */
export async function readPageText(pdf, pageNo, caps, used, OPS) {
  const page = await pdf.getPage(pageNo);
  const viewport = page.getViewport({ scale: 1 });

  const items = [];
  const styles = Object.create(null);
  const reader = page.streamTextContent().getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    Object.assign(styles, value.styles);
    for (const item of value.items) {
      if (typeof item.str !== "string" || item.str === "") continue;
      used.chars += item.str.length;
      items.push(item);
      if (items.length > caps.maxItemsPerPage || used.chars > caps.maxChars) {
        await reader.cancel(new Error("too much text"));
        throw new ReadRefusal("too_much_text");
      }
    }
  }

  let paint = items.map(() => UNMATCHED);
  let shapes = [];
  let images = 0;
  try {
    const watched = await watchImages(() => page.getOperatorList());
    const operatorList = watched.value;
    // An image pdf.js left out still counts: a page whose only picture was too
    // large to open must not look blank (ADR 0085).
    images = imagesPainted(operatorList, OPS) + watched.tooLarge + watched.lost;
    // A font that cannot be looked up counts as Type 3: the walker then treats
    // its glyphs as paint that can cover anything, which is the strict side.
    const isType3Font = (fontId) => {
      try {
        const font = page.commonObjs.get(fontId);
        return typeof font?.isType3Font === "boolean" ? font.isType3Font : true;
      } catch {
        return true;
      }
    };
    const walked = walkPaint(operatorList, OPS, isType3Font);
    paint = paintOfItems(items, walked.painted);
    shapes = walked.shapes;
  } catch {
    // No colours for this page: every item stays unmatched, so it is flagged
    // rather than read as plainly painted.
  }

  const result = {
    pageNo,
    width: viewport.width,
    height: viewport.height,
    rotation: viewport.rotation,
    viewTransform: [...viewport.transform],
    items: items.map((item, i) => {
      const style = styles[item.fontName] ?? {};
      return {
        text: item.str,
        transform: [...item.transform],
        width: item.width,
        // A Type 3 font gives NaN here, which the result schema would refuse.
        ascent: Number.isFinite(style.ascent) ? style.ascent : 0.8,
        descent: Number.isFinite(style.descent) ? style.descent : -0.2,
        fill: paint[i].fill,
        fills: paint[i].fills,
        invisible: paint[i].invisible,
        unmatched: paint[i].unmatched,
        firstSeq: paint[i].firstSeq,
        lastSeq: paint[i].lastSeq,
        glyphStretch: paint[i].glyphStretch,
        glyphStep: paint[i].glyphStep,
      };
    }),
    shapes,
    images,
  };
  page.cleanup();
  return result;
}
