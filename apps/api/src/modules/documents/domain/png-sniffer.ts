import { crc32 } from "node:zlib";
import {
  PICTURE_CAPS,
  pictureFits,
  type PictureCaps,
  type SniffResult,
} from "./sniff-result.js";

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/** The whole IHDR chunk: length, type, 13 bytes of data and the checksum. */
const IHDR_END = 8 + 4 + 4 + 13 + 4;
/** The last chunk of every PNG: length 0, "IEND" and its fixed checksum. */
const IEND = Buffer.from([
  0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);
/** Colour types the specification names: grey, RGB, palette, grey with alpha, RGBA. */
const COLOUR_TYPES = new Set([0, 2, 3, 4, 6]);

const refused: SniffResult = { ok: false, code: "not_png" };

/**
 * A PNG by its bytes: the 8-byte signature, an IHDR chunk first whose checksum
 * is right and whose width and height are within the caps, and an IEND chunk
 * as the very last bytes. Ending exactly at IEND refuses a PNG with a program
 * or an archive appended to it. Nothing is decoded here.
 */
export class PngSniffer {
  constructor(private readonly caps: PictureCaps = PICTURE_CAPS) {}

  sniff(bytes: Buffer): SniffResult {
    if (bytes.length === 0) return { ok: false, code: "empty" };
    if (bytes.length < IHDR_END + IEND.length) return refused;
    if (!bytes.subarray(0, SIGNATURE.length).equals(SIGNATURE)) return refused;
    if (bytes.readUInt32BE(8) !== 13) return refused;
    if (bytes.toString("latin1", 12, 16) !== "IHDR") return refused;
    const checksum = bytes.readUInt32BE(IHDR_END - 4);
    if (crc32(bytes.subarray(12, IHDR_END - 4)) !== checksum) return refused;
    const width = bytes.readUInt32BE(16);
    const height = bytes.readUInt32BE(20);
    if (!pictureFits(width, height, this.caps)) return refused;
    if (!COLOUR_TYPES.has(bytes[25] ?? -1)) return refused;
    if (!bytes.subarray(bytes.length - IEND.length).equals(IEND))
      return refused;
    return { ok: true };
  }
}
