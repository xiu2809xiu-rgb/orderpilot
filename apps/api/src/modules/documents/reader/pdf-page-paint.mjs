// What a page paints, from pdf.js's operator list: every character with the
// colour and render mode in force, and every shape that could lie under or
// over text. Run inside the reader's child process; the rules that read these
// facts (is white text on a band hidden?) are TypeScript in the API.

/**
 * The most shapes one page reports. Keep it equal to MAX_SHAPES_PER_PAGE in
 * reader-messages.ts, which the child cannot import. A page with more reports
 * none, and no shape counts as a background there.
 */
const MAX_SHAPES = 4_000;

/** Further than any page reaches: the box of paint whose extent is not known. */
const EVERYWHERE = 1e7;
const WHOLE_PAGE = [-EVERYWHERE, -EVERYWHERE, EVERYWHERE, EVERYWHERE];

// pdf.js 6.5.438 DrawOPS, the codes inside a constructPath buffer.
const DRAW_MOVE = 0;
const DRAW_LINE = 1;
const DRAW_CLOSE = 4;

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

const isMatrix = (m) =>
  (Array.isArray(m) || ArrayBuffer.isView(m)) &&
  m.length === 6 &&
  [...m].every(Number.isFinite);

/** The matrix `m` applied first, then `ctm` (PDF's `m x ctm`). */
function compose(m, ctm) {
  return [
    m[0] * ctm[0] + m[1] * ctm[2],
    m[0] * ctm[1] + m[1] * ctm[3],
    m[2] * ctm[0] + m[3] * ctm[2],
    m[2] * ctm[1] + m[3] * ctm[3],
    m[4] * ctm[0] + m[5] * ctm[2] + ctm[4],
    m[4] * ctm[1] + m[5] * ctm[3] + ctm[5],
  ];
}

/** No stretch reported is larger: JSON cannot carry Infinity, and no real file comes near it. */
const MAX_REPORTED_STRETCH = 1e6;

const IDENTITY = [1, 0, 0, 1, 0, 0];

/**
 * A glyph whose own advance is under this share of the font size, and at least
 * THINNEST_LETTER, is thin: in Helvetica the letters i, j and l, the apostrophe,
 * the bar (0.26) and the stop (0.28). Honest tight spacing takes the step of
 * each of them under a tenth, so a thin glyph has no step to judge.
 */
const THIN_GLYPH = 0.3;

/**
 * No letter of a text font advances less than this share of the font size:
 * Arial Narrow's i is 0.182 and its apostrophe 0.157, Helvetica's i and l are
 * 0.222 (only a few display faces go lower). A glyph under it is not honest
 * thinness but a width the file gave it, so it keeps its step and is judged:
 * capitals of width 50 set after plain words would lie on one another.
 */
const THINNEST_LETTER = 0.15;

/** A character a person could see: not white space, not a combining mark, not an unseen one. */
const isSeen = (ch) => !/[\s\p{M}\p{C}]/u.test(ch);

/**
 * What one glyph says about being squeezed, from the text state in force when
 * it is shown, so that it does not depend on how pdf.js joined it to its
 * neighbours. `stretch` is how many times its letters are stretched or
 * flattened out of shape (1 or more), and `step` is how far the pen moves
 * along the line for it, in font sizes, or null when that is not known. The
 * step is left unscaled, so that it answers only for character spacing: a
 * narrow letter such as the hyphen at `Tz 30` is honest, and the stretch
 * already speaks for the scales. (The width of the whole item, which the API
 * judges as well, does include Tz: an item of thin letters alone is flagged
 * from about Tz 45 down.)
 */
function squeezeOf(state, glyph) {
  if (state.tm === null) return { stretch: null, step: null };
  const placed = compose(state.tm, state.ctm);
  const along = Math.hypot(placed[0], placed[1]) * state.hScale;
  const up = Math.hypot(placed[2], placed[3]);
  if (!Number.isFinite(along)) return { stretch: null, step: null };
  const stretch =
    along > 0 && up > 0
      ? Math.min(Math.max(along / up, up / along), MAX_REPORTED_STRETCH)
      : MAX_REPORTED_STRETCH;
  // A Type 3 font has its own units, and a vertical one moves the pen down.
  const knowsAdvance =
    !state.type3 &&
    state.fontSize > 0 &&
    typeof glyph.width === "number" &&
    Number.isFinite(glyph.width) &&
    glyph.vmetric === undefined;
  // A thin letter has so little advance to start with that honest tight
  // spacing alone (Tc -2 at 12 points) takes it under MIN_ADVANCE of the API, so
  // only the other glyphs of an item speak for its character spacing. A glyph
  // thinner than any real letter is not exempt: it is the file that made it so.
  const own = knowsAdvance ? glyph.width / 1000 : 0;
  const step =
    knowsAdvance && !(own >= THINNEST_LETTER && own < THIN_GLYPH)
      ? ((glyph.width / 1000) * state.fontSize + state.charSpacing) /
        state.fontSize
      : null;
  return { stretch, step: Number.isFinite(step) ? step : null };
}

/** The box around a box that a matrix maps. */
function boxUnder(m, [x0, y0, x1, y1]) {
  const xs = [];
  const ys = [];
  for (const [x, y] of [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ]) {
    xs.push(m[0] * x + m[2] * y + m[4]);
    ys.push(m[1] * x + m[3] * y + m[5]);
  }
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/** True when the matrix keeps horizontal lines horizontal or turns them a quarter. */
const keepsAxes = (m) =>
  (m[1] === 0 && m[2] === 0) || (m[0] === 0 && m[3] === 0);

/** True when a constructPath buffer is one rectangle: moveTo, three lineTo, closePath. */
export function isRectangle(buffer) {
  if (buffer?.length !== 13) return false;
  const [m, x0, y0, l1, x1, y1, l2, x2, y2, l3, x3, y3, close] = buffer;
  if (m !== DRAW_MOVE || close !== DRAW_CLOSE) return false;
  if (l1 !== DRAW_LINE || l2 !== DRAW_LINE || l3 !== DRAW_LINE) return false;
  const sideways = y0 === y1 && x1 === x2 && y2 === y3 && x3 === x0;
  const upright = x0 === x1 && y1 === y2 && x2 === x3 && y3 === y0;
  return sideways || upright;
}

/** Text render modes that stroke the glyph outlines with the line width. */
const STROKED_MODES = new Set([1, 2, 5, 6]);

/** What the state of the graphics at one moment says about whether paint is plain. */
function freshState() {
  return {
    fill: "#000000",
    mode: 0,
    ctm: [1, 0, 0, 1, 0, 0],
    lineWidth: 1,
    clipped: false,
    alpha: 1,
    softMask: false,
    blendNormal: true,
    // A transfer function (TR or TR2) remaps every colour laid down after it,
    // so a dark fill may be drawn white.
    transfer: false,
    // Until a font is set, and for a font that cannot be identified, its glyphs
    // are procedures this pass does not walk, so they may paint anything.
    type3: true,
    // Text state, which the graphics state keeps and a restore brings back.
    hScale: 1,
    charSpacing: 0,
    fontSize: Number.NaN,
    // The text matrix is not part of it: it starts over at each text object.
    tm: IDENTITY,
  };
}

const fontSizeOf = (size) =>
  typeof size === "number" && Number.isFinite(size)
    ? Math.abs(size)
    : Number.NaN;

/** Applies the keys of an ExtGState that change how paint is laid down. */
function applyGState(state, pairs, isType3Font) {
  if (!Array.isArray(pairs)) {
    state.alpha = Number.NaN;
    return;
  }
  for (const pair of pairs) {
    if (!Array.isArray(pair) || typeof pair[0] !== "string") {
      state.alpha = Number.NaN;
      continue;
    }
    const [key, value] = pair;
    if (key === "ca")
      state.alpha = typeof value === "number" ? value : Number.NaN;
    else if (key === "LW" && typeof value === "number") state.lineWidth = value;
    else if (key === "SMask") state.softMask = value !== false;
    else if (key === "BM") state.blendNormal = value === "source-over";
    // pdf.js sends null for an identity or unreadable function; a later TR that
    // is null (the name /Identity) switches it off again. It is its own flag,
    // because a later gstate with a `ca` entry would undo a trick played on alpha.
    else if (key === "TR") state.transfer = value !== null;
    // An ExtGState can set the font too (`/Font [font size]`), and pdf.js
    // honours it, so a Type 3 font set this way must count as one.
    else if (key === "Font") {
      state.type3 = !Array.isArray(value) || isType3Font(value[0]) !== false;
      state.fontSize = fontSizeOf(Array.isArray(value) ? value[1] : undefined);
    }
  }
}

/** Plain: opaque, unmasked, normal blend, and not under a clip. */
const isPlain = (state) =>
  state.alpha === 1 &&
  !state.softMask &&
  state.blendNormal &&
  !state.clipped &&
  !state.transfer;

/**
 * Walks the operator list once. Returns every character the page paints (in
 * painting order, with the colour and render mode in force), and every shape
 * that could lie under or over text, with `seq`, the index of its operator.
 *
 * A shape is a `backing` only when it is plainly a background: an opaque
 * rectangle with a readable fill colour, painted outside any clip, soft mask,
 * blend mode, form XObject, annotation or transparency group, under a matrix
 * that keeps it a rectangle. Everything else that paints (an image, a stroke, a
 * gradient, a form, a clipped or see-through fill) is still reported, as a
 * shape that can only hide what lies beneath it, because ignoring it would let
 * a file paint a dark band and white over it. A path format this function does
 * not understand makes the page report no shapes at all.
 *
 * Checked against pdf.js 6.5.438: a `constructPath` argument list is
 * [paintingOperator, [pathBuffer or null], minMax or null], where the buffer
 * holds DrawOPS codes with their coordinates and minMax is [minX, minY, maxX,
 * maxY] of the path in the coordinates it was written in, before the current
 * matrix. The operator that painted it is the first element, so a rectangle
 * filled and a rectangle stroked are told apart.
 *
 * `isType3Font(fontId)` says whether the font set by a `setFont`, or by an
 * ExtGState's `Font` entry, is Type 3; it must say true for a font it cannot
 * find out about.
 */
export function walkPaint(operatorList, OPS, isType3Font) {
  const painted = [];
  const shapes = [];
  let usable = true;
  let state = freshState();
  const stack = [];
  // Inside a form or an annotation the matrix is not applied, so a shape there
  // is not placed. Inside a transparency group it is, but cannot be trusted.
  let foreign = 0;
  let grouped = 0;
  // The open marked-content sections, true for an optional-content one (`OC`),
  // and how many of them are open. A hidden layer still reaches the operator
  // list, and its paint is never drawn, so it cannot be a background.
  const marked = [];
  let optional = 0;

  const cover = (seq, box, fill, backing) => {
    if (!box.every(Number.isFinite)) {
      usable = false;
      return;
    }
    shapes.push({ seq, box, fill, backing });
  };

  const fillOps = new Set([
    OPS.fill,
    OPS.eoFill,
    OPS.fillStroke,
    OPS.eoFillStroke,
    OPS.closeFillStroke,
    OPS.closeEOFillStroke,
  ]);
  const strokeOps = new Set([
    OPS.stroke,
    OPS.closeStroke,
    OPS.fillStroke,
    OPS.eoFillStroke,
    OPS.closeFillStroke,
    OPS.closeEOFillStroke,
  ]);
  // Paint whose extent is the unit square under the matrix.
  const imageOps = new Set([
    OPS.paintImageXObject,
    OPS.paintInlineImageXObject,
    OPS.paintImageMaskXObject,
    OPS.paintSolidColorImageMask,
  ]);
  // Paint of many placements at once: its extent is not worked out.
  const imageManyOps = new Set([
    OPS.paintImageXObjectRepeat,
    OPS.paintImageMaskXObjectRepeat,
    OPS.paintInlineImageXObjectGroup,
    OPS.paintImageMaskXObjectGroup,
    OPS.shadingFill,
    OPS.rawFillPath,
  ]);

  const fnArray = operatorList.fnArray;
  for (let i = 0; i < fnArray.length; i += 1) {
    const op = fnArray[i];
    const args = operatorList.argsArray[i];
    if (op === OPS.save) {
      stack.push({ ...state, ctm: [...state.ctm] });
    } else if (op === OPS.restore) {
      const saved = stack.pop();
      if (saved !== undefined) state = saved;
    } else if (op === OPS.paintFormXObjectBegin) {
      stack.push({ ...state, ctm: [...state.ctm] });
      const [matrix, bbox] = args ?? [];
      const into = isMatrix(matrix) ? compose(matrix, state.ctm) : state.ctm;
      // pdf.js draws the form under its own matrix, so the glyphs in it are
      // squeezed by the two together; a shape inside a form is not placed (the
      // `foreign` count), so this only changes what text reads.
      state.ctm = into;
      const reach =
        bbox?.length === 4 && [...bbox].every(Number.isFinite)
          ? boxUnder(into, [bbox[0], bbox[1], bbox[2], bbox[3]])
          : WHOLE_PAGE;
      cover(i, reach, null, false);
      foreign += 1;
    } else if (op === OPS.paintFormXObjectEnd) {
      const saved = stack.pop();
      if (saved !== undefined) state = saved;
      foreign = Math.max(0, foreign - 1);
    } else if (op === OPS.beginAnnotation) {
      stack.push({ ...state, ctm: [...state.ctm] });
      const rect = args?.[1];
      cover(
        i,
        rect?.length === 4 && [...rect].every(Number.isFinite)
          ? [rect[0], rect[1], rect[2], rect[3]]
          : WHOLE_PAGE,
        null,
        false,
      );
      foreign += 1;
    } else if (op === OPS.endAnnotation) {
      const saved = stack.pop();
      if (saved !== undefined) state = saved;
      foreign = Math.max(0, foreign - 1);
    } else if (op === OPS.beginMarkedContent) {
      marked.push(false);
    } else if (op === OPS.beginMarkedContentProps) {
      const isOptional = args?.[0] === "OC";
      marked.push(isOptional);
      if (isOptional) optional += 1;
    } else if (op === OPS.endMarkedContent) {
      // An end with nothing open: the page is not what this pass understands.
      if (marked.length === 0) usable = false;
      else if (marked.pop() === true) optional -= 1;
    } else if (op === OPS.beginGroup) {
      grouped += 1;
    } else if (op === OPS.endGroup) {
      grouped = Math.max(0, grouped - 1);
    } else if (op === OPS.transform) {
      if (isMatrix(args)) state.ctm = compose(args, state.ctm);
      else usable = false;
    } else if (op === OPS.setGState) {
      applyGState(state, args?.[0], isType3Font);
    } else if (op === OPS.clip || op === OPS.eoClip) {
      state.clipped = true;
    } else if (op === OPS.setLineWidth) {
      if (typeof args?.[0] === "number") state.lineWidth = args[0];
    } else if (op === OPS.setFillRGBColor) {
      state.fill = hexOf(args);
    } else if (
      op === OPS.setFillColorN ||
      op === OPS.setFillColorSpace ||
      op === OPS.setFillColor ||
      op === OPS.setFillGray ||
      op === OPS.setFillCMYKColor ||
      op === OPS.setFillTransparent
    ) {
      // A pattern, a shading or a colour the page did not give as RGB: not a
      // colour we can read.
      state.fill = null;
    } else if (op === OPS.setFont) {
      state.type3 = isType3Font(args?.[0]) !== false;
      state.fontSize = fontSizeOf(args?.[1]);
    } else if (op === OPS.beginText) {
      state.tm = IDENTITY;
    } else if (op === OPS.setTextMatrix) {
      const m = isMatrix(args?.[0]) ? args[0] : args;
      state.tm = isMatrix(m) ? [...m] : null;
    } else if (op === OPS.setHScale) {
      state.hScale =
        typeof args?.[0] === "number" ? Math.abs(args[0]) / 100 : Number.NaN;
    } else if (op === OPS.setCharSpacing) {
      state.charSpacing = typeof args?.[0] === "number" ? args[0] : Number.NaN;
    } else if (op === OPS.setTextRenderingMode) {
      state.mode = args?.[0] ?? 0;
    } else if (
      op === OPS.showText ||
      op === OPS.showSpacedText ||
      op === OPS.nextLineShowText ||
      op === OPS.nextLineSetSpacingShowText
    ) {
      // Modes 4 to 7 add the glyphs to the clip: what follows is clipped.
      if (state.mode >= 4) state.clipped = true;
      // The spacing that the double-quote operator sets is not read here: pdf.js
      // turns that operator into setWordSpacing, setCharSpacing and showText
      // before the list reaches this pass (6.5.438), so setCharSpacing holds it.
      // Where a glyph lies is not tracked, so stroked or procedural glyphs cannot
      // be placed: they count as paint anywhere, which only removes backings.
      if (STROKED_MODES.has(state.mode) || state.type3) {
        cover(i, WHOLE_PAGE, null, false);
      }
      for (const glyph of glyphsOf(args) ?? []) {
        if (typeof glyph?.unicode !== "string") continue;
        const squeeze = squeezeOf(state, glyph);
        for (const ch of glyph.unicode.normalize("NFKD")) {
          if (/\s/.test(ch)) continue;
          const seen = isSeen(ch);
          painted.push({
            ch,
            stretch: seen ? squeeze.stretch : null,
            step: seen ? squeeze.step : null,
            fill: state.fill,
            invisible: state.mode === 3 || state.mode === 7,
            seq: i,
          });
        }
      }
    } else if (op === OPS.constructPath) {
      const paintOp = args?.[0];
      const buffer = Array.isArray(args?.[1]) ? args[1][0] : undefined;
      const minMax = args?.[2];
      const wellFormed =
        typeof paintOp === "number" &&
        (buffer === null ||
          (ArrayBuffer.isView(buffer) &&
            buffer.length > 0 &&
            ArrayBuffer.isView(minMax) &&
            minMax.length === 4));
      if (!wellFormed) {
        usable = false;
      } else if (buffer !== null && foreign === 0) {
        const reach = boxUnder(state.ctm, [...minMax]);
        if (fillOps.has(paintOp)) {
          const backing =
            grouped === 0 &&
            optional === 0 &&
            isPlain(state) &&
            state.fill !== null &&
            keepsAxes(state.ctm) &&
            isRectangle(buffer);
          cover(i, reach, backing ? state.fill : null, backing);
        }
        if (strokeOps.has(paintOp)) {
          const scale = Math.max(...state.ctm.slice(0, 4).map(Math.abs));
          const grow = state.lineWidth * scale;
          if (isRectangle(buffer) && keepsAxes(state.ctm)) {
            // Only the border covers: the inside stays the fill's, so a dark
            // band with a border is still a background.
            const h = grow / 2;
            const [x0, y0, x1, y1] = reach;
            for (const band of [
              [x0 - h, y0 - h, x1 + h, y0 + h],
              [x0 - h, y1 - h, x1 + h, y1 + h],
              [x0 - h, y0 - h, x0 + h, y1 + h],
              [x1 - h, y0 - h, x1 + h, y1 + h],
            ]) {
              cover(i, band, null, false);
            }
          } else {
            cover(
              i,
              [
                reach[0] - grow,
                reach[1] - grow,
                reach[2] + grow,
                reach[3] + grow,
              ],
              null,
              false,
            );
          }
        }
      }
    } else if (imageOps.has(op)) {
      if (foreign === 0)
        cover(i, boxUnder(state.ctm, [0, 0, 1, 1]), null, false);
    } else if (imageManyOps.has(op)) {
      if (foreign === 0) cover(i, WHOLE_PAGE, null, false);
    }
  }
  if (shapes.length > MAX_SHAPES) usable = false;
  return { painted, shapes: usable ? shapes : [], shapesUsable: usable };
}
