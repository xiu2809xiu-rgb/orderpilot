// The text of one page, with what pdf.js does not put on a text item: the fill
// colour and the render mode it was painted in, and the shapes painted on the
// page around it (pdf-page-paint.mjs). Run inside the reader's child
// process, which hands the result back as plain data. The indexer and the
// hidden-text rules are TypeScript in the API; this file only gathers facts.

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
 * Lines up the text items (in the order pdf.js gives them, which is painting
 * order) with the painted characters, and says for each item the colours of its
 * characters: `fill` when they all share one, else null, and `fills` the
 * distinct colours seen, because pdf.js joins adjacent shows in one font into
 * one item even when the colour changes between them. `invisible` is true when
 * any character was painted in an invisible render mode. An item whose
 * characters cannot all be found is `unmatched`: its colour is not known, and
 * the rules treat that as a reason to flag it, not as a clean bill.
 */
function paintOfItems(items, painted) {
  let at = 0;
  let steps = 0;
  return items.map((item) => {
    const chars = [...item.str.normalize("NFKC")].filter((c) => !/\s/.test(c));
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
    const seen = [];
    for (const ch of chars) {
      let found = -1;
      for (let k = at; k < painted.length && steps < MAX_SEARCH_STEPS; k += 1) {
        steps += 1;
        if (painted[k].ch === ch) {
          found = k;
          break;
        }
      }
      if (found === -1) continue;
      seen.push(painted[found]);
      at = found + 1;
    }
    if (seen.length !== chars.length) return UNMATCHED;
    // Folded one by one: an item may hold as many characters as the file allows,
    // and spreading them into Math.max would overflow the stack.
    let stretch = 1;
    let step = null;
    for (const p of seen) {
      if (p.stretch !== null && p.stretch > stretch) stretch = p.stretch;
      if (p.step !== null && (step === null || p.step < step)) step = p.step;
    }
    const fills = [...new Set(seen.map((p) => p.fill))];
    return {
      fill: fills.length === 1 ? fills[0] : null,
      fills: fills.filter((fill) => fill !== null),
      invisible: seen.some((p) => p.invisible),
      unmatched: false,
      // Found in painting order, so the first and last are the ends.
      firstSeq: seen[0].seq,
      lastSeq: seen[seen.length - 1].seq,
      // pdf.js joins a squeezed piece into the plain text before it when it
      // starts close behind, and the item's own scale then reads as plain: the
      // glyphs are the only place left where the squeeze shows.
      glyphStretch: stretch,
      glyphStep: step,
    };
  });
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
  try {
    const operatorList = await page.getOperatorList();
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
  };
  page.cleanup();
  return result;
}
