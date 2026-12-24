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

/** Cells of the grid the placed glyphs are kept in, in points. */
const CELL = 32;
const CELL_LIMIT = 30_000;
const cellOf = (v) =>
  Math.max(-CELL_LIMIT, Math.min(CELL_LIMIT, Math.floor(v / CELL)));
const keyOf = (cx, cy) =>
  (cx + CELL_LIMIT) * (2 * CELL_LIMIT + 1) + cy + CELL_LIMIT;

/** The most cells one item may look through before it looks at every placed glyph. */
const MAX_CELLS = 4_096;

/**
 * Sorts the painted glyphs by what is known of where they are. A glyph that
 * pdf.js leaves out of the text (it starts outside the crop box) or that is
 * painted inside an annotation is nobody's text, so it is in no list. A glyph
 * with a place goes in a grid cell. A glyph with no place (a vertical font, a
 * negative font size, a matrix the page did not give) is `loose`: it stays a
 * candidate for every item, in painting order, as every glyph was before the
 * facts were bound by position.
 */
function indexPainted(painted) {
  const cells = new Map();
  const placed = [];
  const loose = [];
  // The unplaced glyphs by character, so the second pass of an item visits
  // only the copies of its own characters (see paintOfItems).
  const looseByChar = new Map();
  painted.forEach((p, k) => {
    if (p.outside || p.annotation) return;
    if (p.x === null || p.y === null) {
      loose.push(k);
      const same = looseByChar.get(p.ch);
      if (same === undefined) looseByChar.set(p.ch, [k]);
      else same.push(k);
      return;
    }
    placed.push(k);
    const key = keyOf(cellOf(p.x), cellOf(p.y));
    const cell = cells.get(key);
    if (cell === undefined) cells.set(key, [k]);
    else cell.push(k);
  });
  return { cells, placed, loose, looseByChar };
}

/**
 * How far from its own line a glyph of an item may start, along the line and
 * across it, in shares of the item's height (its font size on the page).
 * pdf.js builds an item from glyphs that start within a quarter of its height
 * across, and the first glyph starts exactly at the item's origin, so the
 * margins only cover rounding (pdf.js reads its matrices as 32-bit numbers) and
 * a glyph that lies a little past the end; a margin of half a point is the
 * floor for text of no height.
 */
const ALONG_MARGIN = 0.1;
const ACROSS_MARGIN = 0.5;
const MARGIN_FLOOR = 0.5;

/**
 * The glyphs an item may take its facts from, as two lists of indexes in
 * painting order: `placed`, the glyphs whose origin lies in the span of the
 * item (from its origin along its baseline for its width, and across it by the
 * margins above), and `loose`, the glyphs that cannot be placed (see
 * indexPainted). An item whose geometry is not a number cannot be placed, and
 * every glyph that is somebody's text is its pool, as before (`spanned` is
 * false). Null when the search budget is spent, which leaves the item unmatched.
 */
function poolOf(item, painted, index, budget) {
  const t = item.transform;
  const width = item.width;
  const height = Math.hypot(t[2], t[3]);
  const along = Math.hypot(t[0], t[1]);
  const known = [t[4], t[5], width, height, along].every(Number.isFinite);
  if (!known) {
    return { placed: index.placed, loose: index.loose, spanned: false };
  }
  const dx = along > 0 ? t[0] / along : 1;
  const dy = along > 0 ? t[1] / along : 0;
  const reach = Math.max(ALONG_MARGIN * height, MARGIN_FLOOR);
  const across = Math.max(ACROSS_MARGIN * height, MARGIN_FLOOR);
  const end = [t[4] + dx * width, t[5] + dy * width];
  const grow = Math.max(reach, across);
  const x0 = cellOf(Math.min(t[4], end[0]) - grow);
  const x1 = cellOf(Math.max(t[4], end[0]) + grow);
  const y0 = cellOf(Math.min(t[5], end[1]) - grow);
  const y1 = cellOf(Math.max(t[5], end[1]) + grow);
  let near;
  if ((x1 - x0 + 1) * (y1 - y0 + 1) > MAX_CELLS) {
    near = index.placed;
  } else {
    near = [];
    for (let cx = x0; cx <= x1; cx += 1) {
      for (let cy = y0; cy <= y1; cy += 1) {
        const cell = index.cells.get(keyOf(cx, cy));
        if (cell !== undefined) near.push(...cell);
      }
    }
  }
  budget.steps += near.length;
  if (budget.steps >= MAX_SEARCH_STEPS) return null;
  const placed = near.filter((k) => {
    const ux = painted[k].x - t[4];
    const uy = painted[k].y - t[5];
    const lengthwise = ux * dx + uy * dy;
    const crosswise = -ux * dy + uy * dx;
    return (
      lengthwise >= -reach &&
      lengthwise <= width + reach &&
      Math.abs(crosswise) <= across
    );
  });
  placed.sort((p, q) => p - q);
  return { placed, loose: index.loose, spanned: true };
}

/** The first position in a sorted list of indexes that holds a value of `from` or more. */
function lowerBound(list, from) {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid] < from) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * The first painted glyph of a pool, from `from` on in painting order, that
 * `accept` takes, or -1. Each glyph looked at costs a step of the budget, and
 * the budget ending ends the search.
 */
function scan(pool, from, budget, accept) {
  let p = lowerBound(pool.placed, from);
  let l = lowerBound(pool.loose, from);
  for (;;) {
    const a = pool.placed[p];
    const b = pool.loose[l];
    let k;
    if (a === undefined && b === undefined) return -1;
    if (b === undefined || (a !== undefined && a < b)) {
      k = a;
      p += 1;
    } else {
      k = b;
      l += 1;
    }
    if (budget.steps >= MAX_SEARCH_STEPS) return -1;
    budget.steps += 1;
    if (accept(k)) return k;
  }
}

/**
 * Finds an item's characters in the pool from `from` on, in order, and
 * returns their indexes, or null when one is missing. Characters that are not
 * found are skipped, as the search always has: glyphs that pdf.js drops sit
 * between them.
 */
function findInOrder(chars, painted, pool, from, budget) {
  const found = [];
  let at = from;
  for (const ch of chars) {
    const hit = scan(pool, at, budget, (k) => painted[k].ch === ch);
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
function findAsRun(chars, painted, pool, from, budget) {
  const wanted = new Map();
  for (const ch of chars) wanted.set(ch, (wanted.get(ch) ?? 0) + 1);
  const found = [];
  let at = from;
  while (found.length < chars.length) {
    const k = scan(
      pool,
      at,
      budget,
      (j) => (wanted.get(painted[j].ch) ?? 0) > 0,
    );
    if (k === -1) return null;
    wanted.set(painted[k].ch, (wanted.get(painted[k].ch) ?? 0) - 1);
    found.push(k);
    at = k + 1;
  }
  return found;
}

/** What is known of an item that holds no characters: nothing to paint. */
const NOTHING = {
  fill: null,
  fills: [],
  invisible: false,
  unmatched: false,
  firstSeq: null,
  lastSeq: null,
  glyphStretch: 1,
  glyphStep: null,
};

/** What the painted glyphs at `indexes` say about the item that they make up. */
function factsOf(painted, indexes) {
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
 *
 * An item is bound to the glyphs painted where it lies (ADR 0076, amended by
 * #505), and only then are its characters looked for among them, in order. A
 * plain copy of its characters painted elsewhere, which a crafted page puts
 * outside the crop box so that pdf.js drops it from the text, is nobody's
 * paint: bound by characters alone it would be found first and would give
 * its plain facts to the real piece. Where position cannot decide, the facts
 * fall on the strict side: a glyph that lies in the item's span, has one of its
 * characters and was taken by no item is counted into the item (a false flag
 * costs a person one look, a missed one hides text).
 */
export function paintOfItems(items, painted) {
  const index = indexPainted(painted);
  const claimed = new Uint8Array(painted.length);
  const budget = { steps: 0 };
  let at = 0;
  const matches = items.map((item) => {
    const chars = lettersOf(item.str);
    if (chars.length === 0) return { empty: true };
    const pool = poolOf(item, painted, index, budget);
    if (pool === null) return { unmatched: true };
    const find = isRightToLeft(item) ? findAsRun : findInOrder;
    // The glyphs found by place come first: a glyph with no place is nobody's
    // by position, so it may stand in only for an item that has none of its own.
    const indexes =
      find(chars, painted, { placed: pool.placed, loose: [] }, at, budget) ??
      find(chars, painted, pool, at, budget);
    if (indexes === null) return { unmatched: true };
    at = indexes[indexes.length - 1] + 1;
    for (const k of indexes) claimed[k] = 1;
    return {
      chars: new Set(chars),
      indexes,
      // A glyph with no place that the match used says the item may hold more
      // of them than the one it found (see the second pass below).
      usedLoose: indexes.some((k) => painted[k].x === null),
      // Only a span can say that a glyph lies in the item and nowhere else.
      placed: pool.spanned ? pool.placed : [],
    };
  });
  return matches.map((match) => {
    if (match.empty === true) return NOTHING;
    if (match.unmatched === true) return UNMATCHED;
    const extra = [];
    for (const k of match.placed) {
      budget.steps += 1;
      if (claimed[k] === 0 && match.chars.has(painted[k].ch)) extra.push(k);
    }
    // A glyph with no place is nobody's by position, so a decoy copy of the
    // characters painted before the real run is found first, and the real run
    // is left over or found by the next item with the same characters. The
    // item that used any such glyph also takes every unplaced copy of its
    // characters, whichever item took it: the strict side. Each step is
    // charged and the pass stops at the page's budget, because many items can
    // share many unplaced copies (an item then says it was not matched).
    if (match.usedLoose) {
      const own = new Set(match.indexes);
      for (const ch of match.chars) {
        for (const k of index.looseByChar.get(ch) ?? []) {
          budget.steps += 1;
          if (budget.steps >= MAX_SEARCH_STEPS) return UNMATCHED;
          if (!own.has(k)) extra.push(k);
        }
      }
    }
    if (budget.steps >= MAX_SEARCH_STEPS) return UNMATCHED;
    return factsOf(painted, [...match.indexes, ...extra]);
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
    // The crop box and the font matrices let the walker place each glyph the
    // way pdf.js places the text, so that an item can be bound by position.
    const fontMatrixOf = (fontId) => page.commonObjs.get(fontId)?.fontMatrix;
    const walked = walkPaint(operatorList, OPS, isType3Font, {
      view: page.view,
      fontMatrixOf,
    });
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
