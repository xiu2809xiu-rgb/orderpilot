// Turns the bytes of an uploaded PNG or JPEG into the picture a vision model is
// shown (ADR 0085), as a pure function of the bytes and the caps. The child
// process runs it; a test calls it directly. What it returns is always a new
// JPEG, so the metadata of the original (EXIF, GPS, camera, comments) never
// goes anywhere: it is not copied, and only the one orientation number is read.

import jpeg from "jpeg-js";
import pngjs from "pngjs";
import { ModelImageSizer } from "./model-image-sizer.mjs";
import {
  flatten,
  jpegHeaderSize,
  jpegOrientation,
  orient,
  pngHeaderSize,
  scaleDown,
} from "./page-image-pixels.mjs";

const { PNG } = pngjs;

/** The JPEG qualities tried in turn until the picture is under the byte cap. */
const QUALITY_STEPS = [88, 78, 68, 55];
/** A decoder's own memory cap, in MB: a few times the pixels it is allowed. */
const MEMORY_MB_PER_MEGAPIXEL = 8;

const refused = (code) => ({ type: "result", outcome: "refused", code });

/** The decoded pixels, or a result that ends the read. */
function decode(kind, bytes, caps) {
  const header = kind === "png" ? pngHeaderSize(bytes) : jpegHeaderSize(bytes);
  if (header === null) return { end: refused("unreadable") };
  // Checked on the header before a single pixel is decoded.
  if (header.width * header.height > caps.maxMegapixels * 1_000_000) {
    return { end: refused("image_too_large") };
  }
  let decoded;
  try {
    decoded =
      kind === "png"
        ? PNG.sync.read(
            Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength),
          )
        : jpeg.decode(bytes, {
            useTArray: true,
            formatAsRGBA: true,
            maxResolutionInMP: caps.maxMegapixels,
            maxMemoryUsageInMB: Math.ceil(
              caps.maxMegapixels * MEMORY_MB_PER_MEGAPIXEL,
            ),
          });
  } catch {
    return { end: refused("unreadable") };
  }
  // A header that lies about its size is not trusted for anything else.
  if (decoded.width !== header.width || decoded.height !== header.height) {
    return { end: refused("image_too_large") };
  }
  return {
    header,
    pixels: new Uint8Array(
      decoded.data.buffer,
      decoded.data.byteOffset,
      decoded.data.byteLength,
    ),
  };
}

export function encode(rgba, width, height, maxBytes) {
  for (const quality of QUALITY_STEPS) {
    const encoded = jpeg.encode({ data: rgba, width, height }, quality);
    if (encoded.data.length <= maxBytes) return new Uint8Array(encoded.data);
  }
  return null;
}

export function readPageImage(kind, bytes, caps) {
  const decoded = decode(kind, bytes, caps);
  if (decoded.end) return decoded.end;
  const orientation = kind === "jpeg" ? jpegOrientation(bytes) : 1;
  const upright = orient(
    decoded.pixels,
    decoded.header.width,
    decoded.header.height,
    orientation,
  );
  const sizer = new ModelImageSizer(
    { name: "caps", maxEdge: caps.maxEdge, maxTokens: caps.maxTokens },
    caps.longEdge,
  );
  const target = sizer.sizeOf(upright.width, upright.height);
  const scaled = scaleDown(
    flatten(upright.pixels),
    upright.width,
    upright.height,
    target.width,
    target.height,
  );
  const out = encode(scaled.pixels, scaled.width, scaled.height, caps.maxBytes);
  if (out === null) return refused("image_too_large");
  return {
    type: "result",
    outcome: "image",
    mediaType: "image/jpeg",
    width: scaled.width,
    height: scaled.height,
    sourceWidth: upright.width,
    sourceHeight: upright.height,
    orientation,
    bytes: out,
  };
}
