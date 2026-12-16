// The pixel work of the page-image child (ADR 0085): the size a header
// declares, the orientation an EXIF block asks for, the turn, the flattening of
// transparency, and the scale down. Pure functions over bytes and arrays, so
// each can be tested without a process. Every read of a header is bounds
// checked: the bytes come from an upload.

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** The width and height a PNG's header declares, or null when it has none. */
export function pngHeaderSize(bytes) {
  if (bytes.length < 24) return null;
  if (!PNG_SIGNATURE.every((value, at) => bytes[at] === value)) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(12) !== 0x49484452) return null;
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  return width > 0 && height > 0 ? { width, height } : null;
}

const isFrame = (marker) =>
  marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);

/** The size the first frame header of a JPEG declares, or null. */
export function jpegHeaderSize(bytes) {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 2;
  while (at + 4 <= bytes.length) {
    if (bytes[at] !== 0xff) return null;
    const marker = bytes[at + 1];
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    if (marker === 0xda || marker === 0xd9) return null;
    const length = view.getUint16(at + 2);
    if (length < 2 || at + 2 + length > bytes.length) return null;
    if (isFrame(marker)) {
      if (length < 8) return null;
      const height = view.getUint16(at + 5);
      const width = view.getUint16(at + 7);
      return width > 0 && height > 0 ? { width, height } : null;
    }
    at += 2 + length;
  }
  return null;
}

const EXIF_ID = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00];
const ORIENTATION_TAG = 0x0112;

/**
 * The EXIF orientation of a JPEG, 1 to 8, and 1 (upright) when there is none
 * or the block is not well formed. Only the first APP1 Exif block before the
 * scan is read, and only the first image directory of it.
 */
export function jpegOrientation(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 2;
  while (at + 4 <= bytes.length) {
    if (bytes[at] !== 0xff) return 1;
    const marker = bytes[at + 1];
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    if (marker === 0xda || marker === 0xd9) return 1;
    const length = view.getUint16(at + 2);
    if (length < 2 || at + 2 + length > bytes.length) return 1;
    if (marker === 0xe1 && EXIF_ID.every((v, i) => bytes[at + 4 + i] === v)) {
      return orientationOfTiff(view, at + 10, at + 2 + length);
    }
    at += 2 + length;
  }
  return 1;
}

function orientationOfTiff(view, start, end) {
  if (start + 8 > end) return 1;
  const order = view.getUint16(start);
  if (order !== 0x4949 && order !== 0x4d4d) return 1;
  const little = order === 0x4949;
  if (view.getUint16(start + 2, little) !== 42) return 1;
  const directory = start + view.getUint32(start + 4, little);
  if (directory < start || directory + 2 > end) return 1;
  const count = view.getUint16(directory, little);
  for (let index = 0; index < count; index += 1) {
    const entry = directory + 2 + index * 12;
    if (entry + 12 > end) return 1;
    if (view.getUint16(entry, little) === ORIENTATION_TAG) {
      const value = view.getUint16(entry + 8, little);
      return value >= 1 && value <= 8 ? value : 1;
    }
  }
  return 1;
}

/**
 * Turns RGBA pixels upright for an EXIF orientation. Orientations 5 to 8
 * swap the sides. Returns a new array, and leaves the input alone.
 */
export function orient(pixels, width, height, orientation) {
  if (orientation <= 1 || orientation > 8) return { pixels, width, height };
  const swap = orientation >= 5;
  const outWidth = swap ? height : width;
  const outHeight = swap ? width : height;
  const out = new Uint8Array(pixels.length);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let nx;
      let ny;
      switch (orientation) {
        case 2:
          nx = width - 1 - x;
          ny = y;
          break;
        case 3:
          nx = width - 1 - x;
          ny = height - 1 - y;
          break;
        case 4:
          nx = x;
          ny = height - 1 - y;
          break;
        case 5:
          nx = y;
          ny = x;
          break;
        case 6:
          nx = height - 1 - y;
          ny = x;
          break;
        case 7:
          nx = height - 1 - y;
          ny = width - 1 - x;
          break;
        default:
          nx = y;
          ny = width - 1 - x;
          break;
      }
      const from = (y * width + x) * 4;
      const to = (ny * outWidth + nx) * 4;
      out[to] = pixels[from];
      out[to + 1] = pixels[from + 1];
      out[to + 2] = pixels[from + 2];
      out[to + 3] = pixels[from + 3];
    }
  }
  return { pixels: out, width: outWidth, height: outHeight };
}

/** Puts transparent pixels on white, as paper: a JPEG has no alpha. Returns RGBA with alpha 255. */
export function flatten(pixels) {
  const out = new Uint8Array(pixels.length);
  for (let at = 0; at < pixels.length; at += 4) {
    const alpha = pixels[at + 3] / 255;
    for (let channel = 0; channel < 3; channel += 1) {
      out[at + channel] = Math.round(
        pixels[at + channel] * alpha + 255 * (1 - alpha),
      );
    }
    out[at + 3] = 255;
  }
  return out;
}

/** Weights of the source pixels one output pixel covers, by the share of each. */
function weightsOf(sourceSize, targetSize) {
  const scale = sourceSize / targetSize;
  const spans = [];
  for (let index = 0; index < targetSize; index += 1) {
    const from = index * scale;
    const to = Math.min((index + 1) * scale, sourceSize);
    const first = Math.floor(from);
    const last = Math.min(Math.ceil(to) - 1, sourceSize - 1);
    const parts = [];
    for (let source = first; source <= last; source += 1) {
      const share = Math.min(source + 1, to) - Math.max(source, from);
      if (share > 0) parts.push([source, share / scale]);
    }
    spans.push(parts);
  }
  return spans;
}

/**
 * Scales RGBA pixels down by area averaging, one axis and then the other: the
 * way that keeps thin strokes of print readable, and the one that needs no
 * library. A target as large as the source returns the source, because an
 * image is never made larger.
 */
export function scaleDown(pixels, width, height, targetWidth, targetHeight) {
  if (targetWidth >= width && targetHeight >= height) {
    return { pixels, width, height };
  }
  const wide = weightsOf(width, targetWidth);
  const across = new Float32Array(targetWidth * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < targetWidth; x += 1) {
      for (const [source, weight] of wide[x]) {
        const from = (y * width + source) * 4;
        const to = (y * targetWidth + x) * 4;
        for (let c = 0; c < 4; c += 1)
          across[to + c] += pixels[from + c] * weight;
      }
    }
  }
  const tall = weightsOf(height, targetHeight);
  const sums = new Float32Array(targetWidth * targetHeight * 4);
  for (let y = 0; y < targetHeight; y += 1) {
    for (let x = 0; x < targetWidth; x += 1) {
      const to = (y * targetWidth + x) * 4;
      for (const [source, weight] of tall[y]) {
        const from = (source * targetWidth + x) * 4;
        for (let c = 0; c < 4; c += 1)
          sums[to + c] += across[from + c] * weight;
      }
    }
  }
  const out = Uint8Array.from(sums, (value) => Math.round(value));
  return { pixels: out, width: targetWidth, height: targetHeight };
}
