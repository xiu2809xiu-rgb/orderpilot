// Turns one page of a scanned PDF into the picture a vision model is shown
// (ADR 0085), in the page-image child. The checks of the PDF reader run first
// and in the same code (openCheckedPdf), so a file with a script, an
// attachment or a bomb is refused before a single image is drawn. The page is
// then drawn from the pixels pdf.js decodes, without a canvas (pdf-page-compose),
// at the size the sizer gives, and encoded as the pictures of story 1 are.

import { ModelImageSizer } from "./model-image-sizer.mjs";
import { encode } from "./page-image-read.mjs";
import { openCheckedPdf } from "./pdf-open.mjs";
import { watchImages } from "./pdf-image-watch.mjs";
import { collectDraws, densityOf, paintDraws } from "./pdf-page-compose.mjs";

/** How long a decoded image is waited for once the operators are built: it is there already, or it never will be. */
const OBJECT_WAIT_MS = 3_000;
/** A page this many points a side or more is not a sheet of paper. */
const MAX_PAGE_POINTS = 14_400;

const refused = (code, findings = []) => ({
  type: "result",
  outcome: "refused",
  code,
  findings,
});

/** A decoded image of the page by name, or null when it does not arrive in time. */
function objectsOf(page) {
  return (name) =>
    new Promise((resolve) => {
      const store = String(name).startsWith("g_") ? page.commonObjs : page.objs;
      const timer = setTimeout(() => {
        resolve(null);
      }, OBJECT_WAIT_MS);
      try {
        store.get(name, (found) => {
          clearTimeout(timer);
          resolve(found ?? null);
        });
      } catch {
        clearTimeout(timer);
        resolve(null);
      }
    });
}

/**
 * @param {typeof import("pdfjs-dist")} pdfjs
 * @param {Uint8Array} bytes
 * @param {number} pageNo counting from 1
 * @param {object} caps the picture caps, and the reader's limits under `limits`
 */
export async function readPdfPageImage(pdfjs, bytes, pageNo, caps, limits) {
  const opened = await openCheckedPdf(pdfjs, bytes, limits, {
    drawing: true,
  });
  if (opened.refused) {
    return refused(opened.refused.code, opened.refused.findings);
  }
  const { pdf, close } = opened;
  try {
    if (pageNo > pdf.numPages) return refused("unreadable");
    const page = await pdf.getPage(pageNo);
    const viewport = page.getViewport({ scale: 1 });
    if (
      !(viewport.width > 0 && viewport.height > 0) ||
      viewport.width > MAX_PAGE_POINTS ||
      viewport.height > MAX_PAGE_POINTS
    ) {
      return refused("unreadable");
    }
    const watched = await watchImages(() => page.getOperatorList());
    // An image that was left out leaves a page that looks blank, and a model
    // would be shown a picture of less than the paper holds.
    if (watched.tooLarge > 0) return refused("image_too_large");
    if (watched.lost > 0) return refused("unreadable");

    const collected = await collectDraws(
      watched.value,
      pdfjs.OPS,
      objectsOf(page),
    );
    if (collected.unsupported !== undefined) return refused("unreadable");
    const density = densityOf(collected.draws);
    if (collected.draws.length === 0 || !(density > 0)) {
      return refused("unreadable");
    }

    // The page at the resolution of its best scan, brought down by the sizer:
    // never up, so that a small scan is not blown up into a large picture.
    const virtualWidth = Math.max(1, Math.round(viewport.width * density));
    const virtualHeight = Math.max(1, Math.round(viewport.height * density));
    const sizer = new ModelImageSizer(
      { name: "caps", maxEdge: caps.maxEdge, maxTokens: caps.maxTokens },
      caps.longEdge,
    );
    const target = sizer.sizeOf(virtualWidth, virtualHeight);
    const sx = target.width / viewport.width;
    const sy = target.height / viewport.height;
    const v = viewport.transform;
    const toTarget = [
      v[0] * sx,
      v[1] * sy,
      v[2] * sx,
      v[3] * sy,
      v[4] * sx,
      v[5] * sy,
    ];
    const pixels = paintDraws(
      collected.draws,
      toTarget,
      target.width,
      target.height,
    );
    if (pixels === null) return refused("unreadable");
    page.cleanup();

    const out = encode(pixels, target.width, target.height, caps.maxBytes);
    if (out === null) return refused("image_too_large");
    return {
      type: "result",
      outcome: "image",
      mediaType: "image/jpeg",
      width: target.width,
      height: target.height,
      sourceWidth: virtualWidth,
      sourceHeight: virtualHeight,
      orientation: 1,
      bytes: out,
    };
  } finally {
    await close();
  }
}
