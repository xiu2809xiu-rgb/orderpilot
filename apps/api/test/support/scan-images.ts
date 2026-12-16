import jpeg from "jpeg-js";
import pngjs from "pngjs";

// Synthetic page pictures for the tests of the vision reader, made in code: a
// white page with dark bars where printed lines would be, optionally turned,
// noisy or compressed. No real document is read, and nothing here is a font.

const { PNG } = pngjs;

export interface Bar {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly rgb?: readonly [number, number, number];
}

/** RGBA pixels of a white page with the bars painted on it. */
export function paintPage(
  width: number,
  height: number,
  bars: readonly Bar[],
): Uint8Array {
  const data = new Uint8Array(width * height * 4).fill(255);
  for (const bar of bars) {
    const [r, g, b] = bar.rgb ?? [20, 20, 20];
    for (let y = bar.y; y < Math.min(bar.y + bar.h, height); y += 1) {
      for (let x = bar.x; x < Math.min(bar.x + bar.w, width); x += 1) {
        const at = (y * width + x) * 4;
        data[at] = r;
        data[at + 1] = g;
        data[at + 2] = b;
      }
    }
  }
  return data;
}

export function pngOf(data: Uint8Array, width: number, height: number): Buffer {
  const png = new PNG({ width, height });
  png.data = Buffer.from(data);
  return PNG.sync.write(png);
}

export function jpegOf(
  data: Uint8Array,
  width: number,
  height: number,
  quality = 85,
): Buffer {
  return Buffer.from(jpeg.encode({ data, width, height }, quality).data);
}

/**
 * Puts an APP1 Exif block with an orientation, and a comment holding
 * `secret`, right after the start of image, so that a test can look for them
 * in what comes out.
 */
export function withMetadata(
  bytes: Uint8Array,
  orientation: number,
  secret: string,
): Buffer {
  const tiff = Buffer.alloc(8 + 2 + 12 + 4);
  tiff.write("II", 0, "latin1");
  tiff.writeUInt16LE(42, 2);
  tiff.writeUInt32LE(8, 4);
  tiff.writeUInt16LE(1, 8);
  tiff.writeUInt16LE(0x0112, 10);
  tiff.writeUInt16LE(3, 12);
  tiff.writeUInt32LE(1, 14);
  tiff.writeUInt16LE(orientation, 18);
  const exifBody = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff]);
  const app1 = Buffer.concat([Buffer.from([0xff, 0xe1, 0, 0]), exifBody]);
  app1.writeUInt16BE(exifBody.length + 2, 2);
  const text = Buffer.from(secret, "latin1");
  const comment = Buffer.concat([Buffer.from([0xff, 0xfe, 0, 0]), text]);
  comment.writeUInt16BE(text.length + 2, 2);
  return Buffer.concat([
    Buffer.from(bytes.subarray(0, 2)),
    app1,
    comment,
    Buffer.from(bytes.subarray(2)),
  ]);
}

/** A PNG whose header declares a size its data does not have. Only the header is real. */
export function pngDeclaring(width: number, height: number): Buffer {
  const real = pngOf(paintPage(8, 8, []), 8, 8);
  const lie = Buffer.from(real);
  lie.writeUInt32BE(width, 16);
  lie.writeUInt32BE(height, 20);
  return lie;
}

/** The pixels of a JPEG the child made, for a test to look at. */
export function decodeJpeg(bytes: Uint8Array): {
  width: number;
  height: number;
  data: Uint8Array;
} {
  const out = jpeg.decode(bytes, { useTArray: true, formatAsRGBA: true });
  return { width: out.width, height: out.height, data: out.data };
}
