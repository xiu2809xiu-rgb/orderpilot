const utf8 = new TextEncoder();

interface ZipOptions {
  /** How many files its last record says it has. By default as many as it has. */
  says?: number;
  /** How many bytes each header carries besides the name. This app's API writes none. */
  extra?: number;
}

/** Numbers of two or four bytes, written where a ZIP has them. */
function record(
  size: number,
  numbers: readonly (readonly [at: number, value: number, bytes: 2 | 4])[],
): Uint8Array<ArrayBuffer> {
  const view = new DataView(new ArrayBuffer(size));
  for (const [at, value, bytes] of numbers) {
    if (bytes === 4) view.setUint32(at, value, true);
    else view.setUint16(at, value, true);
  }
  return new Uint8Array(view.buffer);
}

function joined(parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const whole = new Uint8Array(
    parts.reduce((sum, part) => sum + part.length, 0),
  );
  let at = 0;
  for (const part of parts) {
    whole.set(part, at);
    at += part.length;
  }
  return whole;
}

/**
 * A ZIP laid out as the API writes an audit pack: each file, unpacked, behind a
 * header that says how long it is, then the list of them, then the last record.
 * What this app never reads of one, such as the checksums, is left at zero.
 */
export function zipOf(
  files: readonly (readonly [name: string, bytes: Uint8Array])[],
  { says = files.length, extra = 0 }: ZipOptions = {},
): { bytes: Uint8Array<ArrayBuffer>; ends: readonly number[] } {
  const ends: number[] = [];
  const places: number[] = [];
  let at = 0;
  const bodies = files.map(([name, bytes]) => {
    const called = utf8.encode(name);
    places.push(at);
    at += 30 + called.length + extra + bytes.length;
    ends.push(at);
    const header = record(30, [
      [0, 0x04034b50, 4],
      [18, bytes.length, 4],
      [22, bytes.length, 4],
      [26, called.length, 2],
      [28, extra, 2],
    ]);
    return joined([header, called, new Uint8Array(extra), bytes]);
  });
  const list = joined(
    files.map(([name, bytes], index) => {
      const called = utf8.encode(name);
      const entry = record(46, [
        [0, 0x02014b50, 4],
        [20, bytes.length, 4],
        [24, bytes.length, 4],
        [28, called.length, 2],
        [42, places[index] ?? 0, 4],
      ]);
      return joined([entry, called]);
    }),
  );
  const last = record(22, [
    [0, 0x06054b50, 4],
    [8, says, 2],
    [10, says, 2],
    [12, list.length, 4],
    [16, at, 4],
  ]);
  return { bytes: joined([...bodies, list, last]), ends };
}
