/** What stands in front of each file of a ZIP, before the file's name. */
const FILE_HEADER = 0x04034b50;
const FILE_HEADER_SIZE = 30;
/** What stands at the very end of one. */
const LAST_RECORD = 0x06054b50;
const LAST_RECORD_SIZE = 22;

const NOTHING = new Uint8Array(0);

function joined(first: Uint8Array, then: Uint8Array): Uint8Array {
  const both = new Uint8Array(first.length + then.length);
  both.set(first);
  both.set(then, first.length);
  return both;
}

const numbersOf = (bytes: Uint8Array) =>
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/**
 * Counts the files of an audit pack while its bytes come in. In front of each
 * file the server writes how long it is, so the count goes from one to the next
 * and searches for nothing: a spreadsheet in the pack is a ZIP itself.
 */
export class ArrivingFiles {
  #count = 0;
  /** What has yet to come of the file under way, its name included. */
  #left = 0;
  /** The start of a header, or the end of the archive so far. */
  #kept: Uint8Array = NOTHING;
  /** True once the files are all here, and the list of them follows. */
  #listed = false;

  /** The files that have come in whole. The index is one of them, and the last. */
  get count(): number {
    return this.#count;
  }

  /**
   * True once the archive has its end, with as many files in its list as have
   * come in. A download can break off in a way that nobody reports.
   */
  get isWhole(): boolean {
    if (this.#kept.length !== LAST_RECORD_SIZE) return false;
    const last = numbersOf(this.#kept);
    return (
      last.getUint32(0, true) === LAST_RECORD &&
      last.getUint16(10, true) === this.#count
    );
  }

  add(piece: Uint8Array): void {
    let rest = piece;
    while (rest.length > 0) {
      if (this.#left > 0) {
        const taken = Math.min(this.#left, rest.length);
        rest = rest.subarray(taken);
        this.#left -= taken;
        if (this.#left === 0) this.#count += 1;
      } else if (this.#listed) {
        this.#kept = joined(this.#kept, rest).slice(-LAST_RECORD_SIZE);
        return;
      } else {
        const taken = Math.min(
          FILE_HEADER_SIZE - this.#kept.length,
          rest.length,
        );
        this.#kept = joined(this.#kept, rest.subarray(0, taken));
        rest = rest.subarray(taken);
        this.#readHeader();
      }
    }
  }

  #readHeader(): void {
    if (this.#kept.length < FILE_HEADER_SIZE) return;
    const header = numbersOf(this.#kept);
    if (header.getUint32(0, true) !== FILE_HEADER) {
      this.#listed = true;
      this.#kept = this.#kept.slice(-LAST_RECORD_SIZE);
      return;
    }
    const [size, name, extra] = [
      header.getUint32(18, true),
      header.getUint16(26, true),
      header.getUint16(28, true),
    ];
    this.#left = size + name + extra;
    this.#kept = NOTHING;
  }
}
