// The byte-level look at a PDF's structure, run inside the reader's child
// process and nowhere else: it inflates untrusted data. Plain JavaScript that
// imports only Node's own modules, so that it runs the same from the source
// tree (the tests) and from dist (the image). Nothing here is typed by tsc.
//
// It does two jobs the first filter of the upload cannot:
//
// 1. It finds the names of active content in the whole file: the parts outside
//    the streams, and the inside of each compressed object stream (PDF 1.5),
//    with the hex escapes of a name (`/J#61vaScript`) undone. Stream bodies
//    (images, fonts, page contents) are skipped, because their bytes are
//    random as far as a name goes, which is why the three-letter names `/JS`
//    and `/AA` are safe to look for here and not in the upload's raw scan.
// 2. It measures every Flate stream's unpacked size against a cap, so that a
//    small stream that inflates to gigabytes is refused before pdf.js opens it.
//
// It fails closed. A stream is measured, or refused as unmeasurable, unless its
// filter is proven free of Flate and of any other filter that grows data: the
// dictionary is read with its escapes undone, as pdf.js reads it, and a filter
// written as a reference, a chain, an unknown name or twice is not measured, so
// it is refused. An object stream that cannot be opened is refused for that.

import { constants, inflateSync } from "node:zlib";

/** The names that make a file active or hidden, and what each one is called in a finding. */
const NAMES = new Map([
  ["JavaScript", "javascript"],
  ["JS", "javascript"],
  ["Launch", "launch"],
  ["OpenAction", "open_action"],
  ["AA", "additional_actions"],
  ["SubmitForm", "submit_form"],
  ["ImportData", "import_data"],
  ["EmbeddedFile", "embedded_file"],
  ["EmbeddedFiles", "embedded_file"],
  ["FileAttachment", "embedded_file"],
  ["RichMedia", "rich_media"],
  ["XFA", "xfa"],
  ["Encrypt", "encrypted"],
]);

const STREAM = Buffer.from("stream");
const END_STREAM = Buffer.from("endstream");
const END = Buffer.from("end");

// A PDF name ends at white space or one of ( ) < > [ ] { } / %.
const NAME = /\/([^\s()<>[\]{}/%]+)/g;

/** The two spellings pdf.js reads as the Flate filter. */
const FLATE = new Set(["FlateDecode", "Fl"]);

/**
 * Filters that do not make data grow past what the file's own size allows (or,
 * for images, are not decoded to read text). Every other name, a run-length or
 * LZW filter included, is treated as one that must be measured and cannot be.
 */
const HARMLESS = new Set([
  "ASCIIHexDecode",
  "AHx",
  "ASCII85Decode",
  "A85",
  "DCTDecode",
  "DCT",
  "JPXDecode",
  "CCITTFaxDecode",
  "CCF",
  "JBIG2Decode",
  "Crypt",
]);

/** A filter written as one name, an array, or something else (a reference). */
const FILTER_KEY =
  /\/Filter(?![^\s()<>[\]{}/%])\s*(\[[^\]]*\]|\/[^\s()<>[\]{}/%]+)?/g;

/** `#41` in a name is the letter A (ISO 32000-1, 7.3.5). */
function unescape(name) {
  return name.replace(/#([0-9a-fA-F]{2})/g, (_, hex) =>
    String.fromCharCode(parseInt(hex, 16)),
  );
}

const isSpace = (byte) =>
  byte === 0x20 || byte === 0x09 || byte === 0x00 || byte === 0x0c;

/** Whether the bytes before `at`, past white space, end a dictionary: `>>`. */
function followsDictionary(buf, at) {
  let i = at - 1;
  while (i >= 0 && (isSpace(buf[i]) || buf[i] === 10 || buf[i] === 13)) i -= 1;
  return i >= 1 && buf[i] === 0x3e && buf[i - 1] === 0x3e;
}

/**
 * The streams of a file: where the keyword is, where the data starts and where
 * it ends. pdf.js allows spaces after the keyword and skips to the end of the
 * line, so a keyword that ends a dictionary but is not followed by a line end
 * is still a stream, one the scan cannot place: it is marked `odd`.
 */
function findStreams(buf) {
  const found = [];
  let from = 0;
  for (;;) {
    const at = buf.indexOf(STREAM, from);
    if (at === -1) return found;
    from = at + STREAM.length;
    // `endstream` holds the word too.
    if (at >= END.length && buf.subarray(at - END.length, at).equals(END)) {
      continue;
    }
    let start = at + STREAM.length;
    while (isSpace(buf[start])) start += 1;
    let odd = false;
    if (buf[start] === 13 && buf[start + 1] === 10) start += 2;
    else if (buf[start] === 10 || buf[start] === 13) start += 1;
    else if (followsDictionary(buf, at)) odd = true;
    else continue;
    const stop = buf.indexOf(END_STREAM, start);
    const end = stop === -1 ? buf.length : stop;
    found.push({ at, start, end, odd });
    from = end;
  }
}

/**
 * What a stream's /Filter comes to: `none`, `flate` (exactly one, which can be
 * measured), `harmless`, or `unknown` (anything else, which must be refused).
 * The text is the whole region before the stream keyword, so a dictionary of
 * any length is seen, and every /Filter in it counts.
 */
function filterOf(dict) {
  const keys = [...dict.matchAll(FILTER_KEY)];
  if (keys.length === 0) return "none";
  if (keys.length > 1) return "unknown";
  const value = keys[0]?.[1] ?? "";
  const names = [...value.matchAll(NAME)].map((m) => m[1] ?? "");
  if (names.length === 0) return "unknown";
  if (names.length === 1 && FLATE.has(names[0])) return "flate";
  if (names.some((name) => FLATE.has(name))) return "unknown";
  return names.every((name) => HARMLESS.has(name)) ? "harmless" : "unknown";
}

/**
 * Whether a stream may be an object stream. pdf.js does not need /Type to open
 * one, so a stream with /N and /First counts too.
 */
function isObjectStream(dict) {
  return (
    /\/Type\s*\/ObjStm(?![^\s()<>[\]{}/%])/.test(dict) ||
    (/\/First(?![^\s()<>[\]{}/%])/.test(dict) &&
      /\/N(?![^\s()<>[\]{}/%])/.test(dict))
  );
}

/**
 * @param {Buffer} buf the file
 * @param {{ maxStreamBytes: number, maxUnpackedBytes: number }} limits
 * @returns {{ findings: string[], unpackedTooLarge: boolean, unscanned: boolean }}
 *   `unpackedTooLarge` is also true for a stream that cannot be measured.
 */
export function scanStructure(buf, limits) {
  const regions = [];
  const findings = new Set();
  let unpackedTooLarge = false;
  let unscanned = false;
  let unpacked = 0;
  let previousEnd = 0;
  for (const stream of findStreams(buf)) {
    // The text between streams: objects, dictionaries, the trailer.
    const text = buf.toString("latin1", previousEnd, stream.at);
    regions.push(text);
    previousEnd = stream.end;
    const dict = unescape(text);
    const filter = stream.odd ? "unknown" : filterOf(dict);
    const objectStream = isObjectStream(dict);

    if (filter === "unknown") {
      unpackedTooLarge = true;
      findings.add("unmeasured_stream");
    }
    if (objectStream && filter !== "flate" && filter !== "none") {
      unscanned = true;
      findings.add("unscanned_object_stream");
    }
    if (filter === "none" && objectStream) {
      regions.push(buf.toString("latin1", stream.start, stream.end));
    }
    if (filter !== "flate") continue;

    const room = Math.min(
      limits.maxStreamBytes,
      limits.maxUnpackedBytes - unpacked,
    );
    if (room < 1) {
      unpackedTooLarge = true;
      continue;
    }
    try {
      const out = inflateSync(buf.subarray(stream.start, stream.end), {
        maxOutputLength: room,
        // A stream cut short still gives what it holds, as pdf.js reads it.
        finishFlush: constants.Z_SYNC_FLUSH,
      });
      unpacked += out.length;
      if (objectStream) regions.push(out.toString("latin1"));
    } catch (error) {
      if (error?.code === "ERR_BUFFER_TOO_LARGE") unpackedTooLarge = true;
      // Any other error is a stream that does not inflate: pdf.js will say so.
    }
  }
  regions.push(buf.toString("latin1", previousEnd));

  for (const text of regions) {
    for (const match of text.matchAll(NAME)) {
      const finding = NAMES.get(unescape(match[1] ?? ""));
      if (finding !== undefined) findings.add(finding);
    }
  }
  return { findings: [...findings], unpackedTooLarge, unscanned };
}
