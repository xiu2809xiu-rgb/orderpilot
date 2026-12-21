import {
  PICTURE_CAPS,
  pictureFits,
  type PictureCaps,
  type SniffResult,
} from "./sniff-result.js";

const refused: SniffResult = { ok: false, code: "not_jpeg" };

/** Start of scan: the entropy-coded data follows, so a frame header must already have been seen. */
const SOS = 0xda;
/** The frame headers that carry the size: SOF0 to SOF15, without DHT (C4), JPG (C8) and DAC (CC). */
const isFrame = (marker: number): boolean =>
  marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);

/**
 * A JPEG by its bytes: SOI, then segments each with a marker and a length
 * until the frame header, whose width and height are read, then the start of scan, and EOI
 * as the very last bytes. Ending exactly at EOI refuses a picture with a
 * program or an archive appended. The scan itself is not decoded.
 */
export class JpegSniffer {
  constructor(private readonly caps: PictureCaps = PICTURE_CAPS) {}

  sniff(bytes: Buffer): SniffResult {
    if (bytes.length === 0) return { ok: false, code: "empty" };
    if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
      return refused;
    }
    if (bytes[bytes.length - 2] !== 0xff || bytes[bytes.length - 1] !== 0xd9) {
      return refused;
    }
    let at = 2;
    let framed = false;
    while (at + 4 <= bytes.length) {
      if (bytes[at] !== 0xff) return refused;
      const marker = bytes[at + 1] ?? 0;
      // 0xFF may repeat as padding before a marker.
      if (marker === 0xff) {
        at += 1;
        continue;
      }
      // A scan after the frame is what a decoder needs: a frame alone is no picture.
      if (marker === SOS) return framed ? { ok: true } : refused;
      if (marker === 0xd9) return refused;
      const length = bytes.readUInt16BE(at + 2);
      if (length < 2 || at + 2 + length > bytes.length) return refused;
      if (isFrame(marker)) {
        if (framed || length < 8) return refused;
        const height = bytes.readUInt16BE(at + 5);
        const width = bytes.readUInt16BE(at + 7);
        if (!pictureFits(width, height, this.caps)) return refused;
        framed = true;
      }
      at += 2 + length;
    }
    return refused;
  }
}
