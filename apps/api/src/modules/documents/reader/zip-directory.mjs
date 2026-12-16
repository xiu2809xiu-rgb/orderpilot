// Reads a ZIP archive's central directory and nothing else: no entry is
// unpacked here. The upload's XLSX sniffer judges the directory before any
// byte is inflated, and the spreadsheet reader's child uses the same parse to
// check what each entry really unpacks to. Plain JavaScript, with a
// declaration file beside it, because the child runs from its own file
// (ADR 0082). It trusts nothing in the bytes: every offset is bounds-checked.

const END_SIGNATURE = 0x06054b50;
const DIRECTORY_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const END_SIZE = 22;
const DIRECTORY_ENTRY_SIZE = 46;
const LOCAL_HEADER_SIZE = 30;

function view(bytes) {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

/**
 * The position of the end-of-directory record, or -1. It takes the LAST end
 * signature anywhere in the file, as JSZip (under ExcelJS) does, and then
 * demands its comment reach the end of the file. Taking any earlier record
 * that fits would let a second directory hide in a comment: the checks here
 * would judge one directory and the parser would open another.
 */
function findEnd(bytes) {
  const data = view(bytes);
  for (let at = bytes.length - END_SIZE; at >= 0; at -= 1) {
    if (data.getUint32(at, true) !== END_SIGNATURE) continue;
    return at + END_SIZE + data.getUint16(at + 20, true) === bytes.length
      ? at
      : -1;
  }
  return -1;
}

/**
 * The entries of the archive, or why it has no readable directory. `reason`
 * is one of: no_end, zip64, multi_disk, bad_directory, too_many_entries.
 */
export function readZipDirectory(bytes, maxEntries) {
  if (bytes.length < END_SIZE) return { ok: false, reason: "no_end" };
  const end = findEnd(bytes);
  if (end === -1) return { ok: false, reason: "no_end" };
  const data = view(bytes);
  const disk = data.getUint16(end + 4, true);
  const directoryDisk = data.getUint16(end + 6, true);
  const onDisk = data.getUint16(end + 8, true);
  const total = data.getUint16(end + 10, true);
  const size = data.getUint32(end + 12, true);
  const offset = data.getUint32(end + 16, true);
  if (disk !== 0 || directoryDisk !== 0 || onDisk !== total) {
    return { ok: false, reason: "multi_disk" };
  }
  // The 64-bit forms are for archives past 4 GiB or 65535 entries: no workbook the upload takes.
  if (total === 0xffff || size === 0xffffffff || offset === 0xffffffff) {
    return { ok: false, reason: "zip64" };
  }
  if (total > maxEntries) return { ok: false, reason: "too_many_entries" };
  if (offset + size > end) return { ok: false, reason: "bad_directory" };

  const entries = [];
  let at = offset;
  for (let index = 0; index < total; index += 1) {
    if (
      at + DIRECTORY_ENTRY_SIZE > offset + size ||
      data.getUint32(at, true) !== DIRECTORY_SIGNATURE
    ) {
      return { ok: false, reason: "bad_directory" };
    }
    const nameLength = data.getUint16(at + 28, true);
    const extraLength = data.getUint16(at + 30, true);
    const commentLength = data.getUint16(at + 32, true);
    const next =
      at + DIRECTORY_ENTRY_SIZE + nameLength + extraLength + commentLength;
    if (next > offset + size) return { ok: false, reason: "bad_directory" };
    entries.push({
      name: Buffer.from(
        bytes.buffer,
        bytes.byteOffset + at + DIRECTORY_ENTRY_SIZE,
        nameLength,
      ).toString("utf8"),
      flags: data.getUint16(at + 8, true),
      method: data.getUint16(at + 10, true),
      compressedSize: data.getUint32(at + 20, true),
      size: data.getUint32(at + 24, true),
      offset: data.getUint32(at + 42, true),
    });
    at = next;
  }
  if (at !== offset + size) return { ok: false, reason: "bad_directory" };
  return { ok: true, entries, directoryOffset: offset };
}

/** The packed bytes of an entry, found through its local header, or null when they do not fit. */
export function packedBytesOf(bytes, entry, directoryOffset) {
  const data = view(bytes);
  if (entry.offset + LOCAL_HEADER_SIZE > directoryOffset) return null;
  if (data.getUint32(entry.offset, true) !== LOCAL_SIGNATURE) return null;
  const start =
    entry.offset +
    LOCAL_HEADER_SIZE +
    data.getUint16(entry.offset + 26, true) +
    data.getUint16(entry.offset + 28, true);
  const stop = start + entry.compressedSize;
  if (stop > directoryOffset) return null;
  return bytes.subarray(start, stop);
}
