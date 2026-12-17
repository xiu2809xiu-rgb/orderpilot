// Draws the pictures of one PDF page without a canvas (ADR 0085). pdf.js hands
// back the decoded pixels of every image it met, and the operator list says
// where each one goes; this file follows the list, places each image, and lays
// them on a white page at the size the model will be shown. It draws nothing
// else: a scan is its images, and the text and vectors on top of one are in
// the text layer. A page it cannot draw honestly (a clip it does not
// understand, an image that did not arrive) is reported, never guessed at.
//
// Two passes: `collectDraws` follows the operators and says what is to be
// drawn and where, so that the size of the picture can follow the best
// resolution on the page (a picture is never made larger than its scan);
// `paintDraws` lays them down, each one reduced by area averaging to the size
// it is drawn at before it is placed.

import { isRectangle } from "./pdf-page-paint.mjs";
import { scaleDown } from "./page-image-pixels.mjs";

/** More placements than this on one page and the page is not drawn: it is not a scan. */
const MAX_DRAWS = 4_000;

// A matrix is [a, b, c, d, e, f] as pdf.js writes it; `mul(m, n)` applies m
// first and then n, the order in which the transform operator concatenates.
const IDENTITY = [1, 0, 0, 1, 0, 0];
const mul = (m, n) => [
  m[0] * n[0] + m[1] * n[2],
  m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2],
  m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4],
  m[4] * n[1] + m[5] * n[3] + n[5],
];
const inverse = (m) => {
  const det = m[0] * m[3] - m[1] * m[2];
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return null;
  return [
    m[3] / det,
    -m[1] / det,
    -m[2] / det,
    m[0] / det,
    (m[2] * m[5] - m[3] * m[4]) / det,
    (m[1] * m[4] - m[0] * m[5]) / det,
  ];
};
const isMatrix = (m) =>
  m?.length === 6 && Array.from(m).every((v) => Number.isFinite(v));

/** A colour as [r, g, b] from the argument of a fill-colour operator, or null for one that is not plain RGB. */
function rgbOf(args) {
  if (typeof args?.[0] === "string") {
    const hex = /^#([0-9a-f]{6})$/i.exec(args[0]);
    if (hex === null) return null;
    const n = Number.parseInt(hex[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  if (args?.length === 3 && args.every((v) => Number.isFinite(v))) {
    return [args[0], args[1], args[2]].map((v) =>
      Math.min(255, Math.max(0, Math.round(v))),
    );
  }
  return null;
}

const cloneState = (state) => ({ ...state, clips: [...state.clips] });

/** Adds a rectangle, in the space the matrix leads to the page from, to what is clipped. */
function clipped(state, matrix, box) {
  const [x0, y0, x1, y1] = box;
  return {
    ...state,
    clips: [
      ...state.clips,
      {
        matrix,
        rect: [
          Math.min(x0, x1),
          Math.min(y0, y1),
          Math.max(x0, x1),
          Math.max(y0, y1),
        ],
      },
    ],
  };
}

/**
 * Follows the operator list and returns the placements of pictures, or
 * `unsupported` with a short word when the page cannot be drawn honestly.
 *
 * @param {{ fnArray: number[], argsArray: unknown[] }} operatorList
 * @param {Record<string, number>} OPS
 * @param {(name: string) => Promise<unknown>} objectOf an image object by name, or null when it never arrived
 */
export async function collectDraws(operatorList, OPS, objectOf) {
  const draws = [];
  const stack = [];
  let state = { ctm: IDENTITY, fill: null, clips: [], unknownClip: false };
  let pendingClip = false;

  const add = (draw) => {
    if (state.unknownClip) return "clip";
    draws.push({ ...draw, fill: state.fill, clips: [...state.clips] });
    return draws.length > MAX_DRAWS ? "too_many_draws" : null;
  };
  const fetched = async (name) => {
    const found = await objectOf(name);
    return found ?? null;
  };
  /** A mask or an image given as a name or as the object itself. */
  const resolved = async (value) => {
    if (typeof value?.data === "string") {
      const found = await fetched(value.data);
      return found === null ? null : { ...found, count: value.count };
    }
    return value ?? null;
  };

  for (let at = 0; at < operatorList.fnArray.length; at += 1) {
    const op = operatorList.fnArray[at];
    const args = operatorList.argsArray[at];
    let problem = null;
    if (op === OPS.save) {
      stack.push(cloneState(state));
    } else if (op === OPS.restore) {
      state = stack.pop() ?? state;
    } else if (op === OPS.transform) {
      if (!isMatrix(args)) return { unsupported: "matrix" };
      state = { ...state, ctm: mul(Array.from(args), state.ctm) };
    } else if (op === OPS.paintFormXObjectBegin) {
      stack.push(cloneState(state));
      const [matrix, bbox] = args ?? [];
      if (isMatrix(matrix)) {
        state = { ...state, ctm: mul(Array.from(matrix), state.ctm) };
      }
      if (bbox?.length === 4) state = clipped(state, state.ctm, bbox);
    } else if (op === OPS.beginGroup) {
      stack.push(cloneState(state));
      const group = args?.[0];
      if (group?.bbox?.length === 4) {
        const within = isMatrix(group.matrix)
          ? mul(Array.from(group.matrix), state.ctm)
          : state.ctm;
        state = clipped(state, within, group.bbox);
      }
    } else if (op === OPS.paintFormXObjectEnd || op === OPS.endGroup) {
      state = stack.pop() ?? state;
    } else if (op === OPS.setFillRGBColor) {
      state = { ...state, fill: rgbOf(args) };
    } else if (
      op === OPS.setFillColorN ||
      op === OPS.setFillColorSpace ||
      op === OPS.setFillColor ||
      op === OPS.setFillGray ||
      op === OPS.setFillCMYKColor ||
      op === OPS.setFillTransparent
    ) {
      // A pattern or a colour that is not plain RGB: a mask is drawn black.
      state = { ...state, fill: null };
    } else if (op === OPS.clip || op === OPS.eoClip) {
      pendingClip = true;
    } else if (op === OPS.constructPath) {
      if (pendingClip) {
        pendingClip = false;
        const buffer = Array.isArray(args?.[1]) ? args[1][0] : undefined;
        if (buffer !== undefined && buffer !== null && isRectangle(buffer)) {
          const xs = [buffer[1], buffer[4], buffer[7], buffer[10]];
          const ys = [buffer[2], buffer[5], buffer[8], buffer[11]];
          state = clipped(state, state.ctm, [
            Math.min(...xs),
            Math.min(...ys),
            Math.max(...xs),
            Math.max(...ys),
          ]);
        } else {
          // Only a picture drawn under it is affected, and it is not drawn.
          state = { ...state, unknownClip: true };
        }
      }
    } else if (op === OPS.paintImageXObject) {
      const image = await fetched(args?.[0]);
      if (image === null) return { unsupported: "missing_image" };
      problem = add({ image, mask: false, matrix: state.ctm });
    } else if (op === OPS.paintInlineImageXObject) {
      problem = add({ image: args?.[0], mask: false, matrix: state.ctm });
    } else if (op === OPS.paintImageMaskXObject) {
      const image = await resolved(args?.[0]);
      if (image === null) return { unsupported: "missing_image" };
      problem = add({ image, mask: true, matrix: state.ctm });
    } else if (op === OPS.paintSolidColorImageMask) {
      const solid = { width: 1, height: 1, data: new Uint8Array([0]) };
      problem = add({ image: solid, mask: true, matrix: state.ctm });
    } else if (op === OPS.paintImageXObjectRepeat) {
      const [name, scaleX, scaleY, positions] = args ?? [];
      const image = await fetched(name);
      if (image === null) return { unsupported: "missing_image" };
      for (let k = 0; k + 1 < positions.length && problem === null; k += 2) {
        const place = [scaleX, 0, 0, scaleY, positions[k], positions[k + 1]];
        problem = add({ image, mask: false, matrix: mul(place, state.ctm) });
      }
    } else if (op === OPS.paintImageMaskXObjectRepeat) {
      const [data, scaleX, skewX, skewY, scaleY, positions] = args ?? [];
      const image = await resolved(data);
      if (image === null) return { unsupported: "missing_image" };
      for (let k = 0; k + 1 < positions.length && problem === null; k += 2) {
        const place = [
          scaleX,
          skewX,
          skewY,
          scaleY,
          positions[k],
          positions[k + 1],
        ];
        problem = add({ image, mask: true, matrix: mul(place, state.ctm) });
      }
    } else if (op === OPS.paintInlineImageXObjectGroup) {
      const [sheet, entries] = args ?? [];
      for (const entry of entries ?? []) {
        if (problem !== null) break;
        if (!isMatrix(entry.transform)) return { unsupported: "matrix" };
        problem = add({
          image: sheet,
          crop: [entry.x, entry.y, entry.w, entry.h],
          mask: false,
          matrix: mul(Array.from(entry.transform), state.ctm),
        });
      }
    } else if (op === OPS.paintImageMaskXObjectGroup) {
      for (const entry of args?.[0] ?? []) {
        if (problem !== null) break;
        if (!isMatrix(entry.transform)) return { unsupported: "matrix" };
        const image = await resolved(entry);
        if (image === null) return { unsupported: "missing_image" };
        problem = add({
          image,
          mask: true,
          matrix: mul(Array.from(entry.transform), state.ctm),
        });
      }
    }
    if (problem !== null) return { unsupported: problem };
  }
  return { draws };
}

/** Resolution of the best scan on the page, in pixels per point. Zero when nothing is drawn. */
export function densityOf(draws) {
  let best = 0;
  for (const draw of draws) {
    const [, , w, h] = cropOf(draw);
    const across = Math.hypot(draw.matrix[0], draw.matrix[1]);
    const down = Math.hypot(draw.matrix[2], draw.matrix[3]);
    if (across > 0 && Number.isFinite(w / across))
      best = Math.max(best, w / across);
    if (down > 0 && Number.isFinite(h / down)) best = Math.max(best, h / down);
  }
  return best;
}

const cropOf = (draw) =>
  draw.crop ?? [0, 0, draw.image.width, draw.image.height];

/**
 * An image object as premultiplied RGBA of its own size, or null when its
 * data is shorter than its size says. A mask paints its fill colour where its
 * bit is 0 (the way pdf.js hands it over) and nothing where it is 1.
 */
export function premultipliedOf(draw) {
  const { image } = draw;
  const [cx, cy, cw, ch] = cropOf(draw);
  const { width, height, data } = image;
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    !data ||
    cx < 0 ||
    cy < 0 ||
    cw < 1 ||
    ch < 1 ||
    cx + cw > width ||
    cy + ch > height
  ) {
    return null;
  }
  const out = new Uint8Array(cw * ch * 4);
  const rowBytes = (width + 7) >> 3;
  let sample;
  if (draw.mask) {
    if (data.length < rowBytes * height) return null;
    const [r, g, b] = draw.fill ?? [0, 0, 0];
    sample = (x, y) =>
      ((data[y * rowBytes + (x >> 3)] >> (7 - (x & 7))) & 1) === 0
        ? [r, g, b, 255]
        : [0, 0, 0, 0];
  } else if (image.kind === 1) {
    if (data.length < rowBytes * height) return null;
    sample = (x, y) => {
      const v = (data[y * rowBytes + (x >> 3)] >> (7 - (x & 7))) & 1 ? 255 : 0;
      return [v, v, v, 255];
    };
  } else if (image.kind === 2) {
    if (data.length < width * height * 3) return null;
    sample = (x, y) => {
      const i = (y * width + x) * 3;
      return [data[i], data[i + 1], data[i + 2], 255];
    };
  } else if (image.kind === 3) {
    if (data.length < width * height * 4) return null;
    sample = (x, y) => {
      const i = (y * width + x) * 4;
      const a = data[i + 3];
      return [
        Math.round((data[i] * a) / 255),
        Math.round((data[i + 1] * a) / 255),
        Math.round((data[i + 2] * a) / 255),
        a,
      ];
    };
  } else {
    return null;
  }
  for (let y = 0; y < ch; y += 1) {
    for (let x = 0; x < cw; x += 1) {
      const px = sample(cx + x, cy + y);
      const at = (y * cw + x) * 4;
      out[at] = px[0];
      out[at + 1] = px[1];
      out[at + 2] = px[2];
      out[at + 3] = px[3];
    }
  }
  return { pixels: out, width: cw, height: ch };
}

/**
 * Lays the placements on a white page of the given size. `toTarget` takes page
 * space to the picture's pixels (the viewport's transform, which holds the
 * page's /Rotate, and the scale to the size). Gives the opaque RGBA pixels, or
 * null when an image's data is not what its size says.
 */
export function paintDraws(draws, toTarget, width, height) {
  const canvas = new Uint8Array(width * height * 4).fill(255);
  for (const draw of draws) {
    const source = premultipliedOf(draw);
    if (source === null) return null;
    const toDevice = mul(draw.matrix, toTarget);
    const back = inverse(toDevice);
    if (back === null) continue;
    const across = Math.hypot(toDevice[0], toDevice[1]);
    const down = Math.hypot(toDevice[2], toDevice[3]);
    // Reduced to about the size it is drawn at, by area averaging, so that a
    // thin stroke of a 300 dpi scan survives; an image is never enlarged first.
    const reduced = scaleDown(
      source.pixels,
      source.width,
      source.height,
      Math.max(1, Math.min(source.width, Math.round(across))),
      Math.max(1, Math.min(source.height, Math.round(down))),
    );
    const clips = draw.clips.map((clip) => ({
      back: inverse(mul(clip.matrix, toTarget)),
      rect: clip.rect,
    }));
    if (clips.some((clip) => clip.back === null)) continue;
    const corners = [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ].map(([u, v]) => [
      u * toDevice[0] + v * toDevice[2] + toDevice[4],
      u * toDevice[1] + v * toDevice[3] + toDevice[5],
    ]);
    const x0 = Math.max(0, Math.floor(Math.min(...corners.map((c) => c[0]))));
    const x1 = Math.min(
      width,
      Math.ceil(Math.max(...corners.map((c) => c[0]))),
    );
    const y0 = Math.max(0, Math.floor(Math.min(...corners.map((c) => c[1]))));
    const y1 = Math.min(
      height,
      Math.ceil(Math.max(...corners.map((c) => c[1]))),
    );
    for (let y = y0; y < y1; y += 1) {
      for (let x = x0; x < x1; x += 1) {
        const px = x + 0.5;
        const py = y + 0.5;
        const u = px * back[0] + py * back[2] + back[4];
        const v = px * back[1] + py * back[3] + back[5];
        if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
        if (
          clips.some(({ back: b, rect }) => {
            const cx = px * b[0] + py * b[2] + b[4];
            const cy = px * b[1] + py * b[3] + b[5];
            return cx < rect[0] || cx > rect[2] || cy < rect[1] || cy > rect[3];
          })
        ) {
          continue;
        }
        // Row 0 of an image is at the top, which is v = 1 of the unit square.
        const ix = Math.min(reduced.width - 1, Math.floor(u * reduced.width));
        const iy = Math.min(
          reduced.height - 1,
          Math.floor((1 - v) * reduced.height),
        );
        const from = (iy * reduced.width + ix) * 4;
        const keep = 1 - reduced.pixels[from + 3] / 255;
        const to = (y * width + x) * 4;
        for (let c = 0; c < 3; c += 1) {
          canvas[to + c] = Math.round(
            reduced.pixels[from + c] + canvas[to + c] * keep,
          );
        }
      }
    }
  }
  return canvas;
}
