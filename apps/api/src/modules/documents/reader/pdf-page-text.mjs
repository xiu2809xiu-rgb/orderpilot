// The text of one page, with what pdf.js does not put on a text item: the fill
// colour and the render mode it was painted in. Run inside the reader's child
// process, which hands the result back as plain data. The indexer and the
// hidden-text rules are TypeScript in the API; this file only gathers facts.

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

function hexOf(args) {
  if (typeof args?.[0] === "string") return args[0].toLowerCase();
  if (args?.length === 3 && args.every((v) => Number.isInteger(v))) {
    return `#${args.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
  }
  return null;
}

/** The glyph list a text-showing operator carries, or null. */
function glyphsOf(args) {
  if (Array.isArray(args?.[0])) return args[0];
  if (Array.isArray(args?.[2])) return args[2];
  return null;
}

/**
 * Every character the page paints, in painting order, with the colour and the
 * render mode in force. The graphics state is saved and restored as the page
 * does, so a white fill set inside a q ... Q does not leak out.
 */
function paintedCharacters(operatorList, OPS) {
  const painted = [];
  const stack = [];
  let fill = "#000000";
  let mode = 0;
  for (let i = 0; i < operatorList.fnArray.length; i += 1) {
    const op = operatorList.fnArray[i];
    const args = operatorList.argsArray[i];
    if (op === OPS.save || op === OPS.paintFormXObjectBegin) {
      stack.push([fill, mode]);
    } else if (op === OPS.restore || op === OPS.paintFormXObjectEnd) {
      const saved = stack.pop();
      if (saved !== undefined) [fill, mode] = saved;
    } else if (op === OPS.setFillRGBColor) {
      fill = hexOf(args);
    } else if (op === OPS.setFillColorN || op === OPS.setFillColorSpace) {
      // A pattern or a shading: the colour is not one we can read.
      fill = null;
    } else if (op === OPS.setTextRenderingMode) {
      mode = args?.[0] ?? 0;
    } else if (
      op === OPS.showText ||
      op === OPS.showSpacedText ||
      op === OPS.nextLineShowText ||
      op === OPS.nextLineSetSpacingShowText
    ) {
      for (const glyph of glyphsOf(args) ?? []) {
        if (typeof glyph?.unicode !== "string") continue;
        for (const ch of glyph.unicode.normalize("NFKC")) {
          if (/\s/.test(ch)) continue;
          painted.push({ ch, fill, invisible: mode === 3 || mode === 7 });
        }
      }
    }
  }
  return painted;
}

/** What is known of an item's paint when its characters were not found: nothing, and it says so. */
const UNMATCHED = {
  fill: null,
  fills: [],
  invisible: false,
  unmatched: true,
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
      return { fill: null, fills: [], invisible: false, unmatched: false };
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
    const fills = [...new Set(seen.map((p) => p.fill))];
    return {
      fill: fills.length === 1 ? fills[0] : null,
      fills: fills.filter((fill) => fill !== null),
      invisible: seen.some((p) => p.invisible),
      unmatched: false,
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
  try {
    const operatorList = await page.getOperatorList();
    paint = paintOfItems(items, paintedCharacters(operatorList, OPS));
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
        ascent: typeof style.ascent === "number" ? style.ascent : 0.8,
        descent: typeof style.descent === "number" ? style.descent : -0.2,
        fill: paint[i].fill,
        fills: paint[i].fills,
        invisible: paint[i].invisible,
        unmatched: paint[i].unmatched,
      };
    }),
  };
  page.cleanup();
  return result;
}
