import { crc32 } from "node:zlib";
import { SINGAPORE_OFFSET_MS } from "@orderpilot/shared";

const LOCAL_HEADER = 0x04034b50;
const CENTRAL_HEADER = 0x02014b50;
const END_OF_ARCHIVE = 0x06054b50;
/** Version 2.0 of the format, which is all that a plain archive with folders needs. */
const VERSION = 20;
/** The names are UTF-8. */
const UTF8_NAMES = 0x0800;

/** These two values themselves send a reader to the larger format, so an archive stays below them. */
const NO_ENTRIES = 0xffff;
const NO_BYTES = 0xffffffff;

/** The day and the time as the format has them: two seconds apart, no time zone, and never before 1980. */
function dosTime(at: Date): { time: number; day: number } {
  const local = new Date(at.getTime() + SINGAPORE_OFFSET_MS);
  const year = Math.min(Math.max(local.getUTCFullYear() - 1980, 0), 127);
  return {
    time:
      (local.getUTCHours() << 11) |
      (local.getUTCMinutes() << 5) |
      (local.getUTCSeconds() >> 1),
    day: (year << 9) | ((local.getUTCMonth() + 1) << 5) | local.getUTCDate(),
  };
}

/**
 * Writes a ZIP archive piece by piece, so an archive of any size leaves without
 * ever being held as a whole. The files are stored and not packed: a PDF and a
 * picture are packed already. It writes the plain format, below 4 GB and 65,535
 * files, and refuses what would need the larger one.
 */
export class ZipWriter {
  private offset = 0;
  private readonly first: Buffer[] = [];
  private readonly rest: Buffer[] = [];

  /**
   * One file, as the archive holds it: a header, and then the bytes as they
   * are. A `leading` file is listed first wherever it was written.
   */
  add(
    path: string,
    bytes: Uint8Array,
    at: Date,
    { leading = false } = {},
  ): readonly [header: Uint8Array, bytes: Uint8Array] {
    const name = Buffer.from(path, "utf8");
    const { time, day } = dosTime(at);
    const sum = crc32(bytes);

    // The same fields stand in the header and in the list at the end.
    const facts = Buffer.alloc(22);
    facts.writeUInt16LE(UTF8_NAMES, 0);
    // Method 0 at offset 2: stored.
    facts.writeUInt16LE(time, 4);
    facts.writeUInt16LE(day, 6);
    facts.writeUInt32LE(sum, 8);
    facts.writeUInt32LE(bytes.byteLength, 12);
    facts.writeUInt32LE(bytes.byteLength, 16);
    facts.writeUInt16LE(name.byteLength, 20);

    const start = Buffer.alloc(6);
    start.writeUInt32LE(LOCAL_HEADER, 0);
    start.writeUInt16LE(VERSION, 4);
    // Two bytes more: no extra field.
    const header = Buffer.concat([start, facts, Buffer.alloc(2), name]);

    const listed = Buffer.alloc(8);
    listed.writeUInt32LE(CENTRAL_HEADER, 0);
    listed.writeUInt16LE(VERSION, 4);
    listed.writeUInt16LE(VERSION, 6);
    // No extra field, no comment, the first disk, no attributes, and then where it starts.
    const place = Buffer.alloc(16);
    place.writeUInt32LE(this.offset, 12);
    const entry = Buffer.concat([listed, facts, place, name]);

    this.offset += header.byteLength + bytes.byteLength;
    (leading ? this.first : this.rest).push(entry);
    if (this.offset >= NO_BYTES || this.count >= NO_ENTRIES) {
      throw new RangeError("The archive is too large for the plain ZIP format");
    }
    return [header, bytes];
  }

  /** The list of the files, without which no program opens the archive. */
  end(): Uint8Array {
    const list = Buffer.concat([...this.first, ...this.rest]);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(END_OF_ARCHIVE, 0);
    end.writeUInt16LE(this.count, 8);
    end.writeUInt16LE(this.count, 10);
    end.writeUInt32LE(list.byteLength, 12);
    end.writeUInt32LE(this.offset, 16);
    return Buffer.concat([list, end]);
  }

  private get count(): number {
    return this.first.length + this.rest.length;
  }
}
