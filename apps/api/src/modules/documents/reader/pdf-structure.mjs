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
// It is a second parser beside pdf.js, so every place where the two read a file
// differently is a way past it. It fails closed where it can: a stream is
// measured, or refused as unmeasurable, unless its filter is proven free of
// Flate and of any other filter that grows data. The dictionary is read with
// its escapes undone, as pdf.js reads it, under both of the keys pdf.js reads
// (/Filter and the short /F), and a filter written as a reference, a chain, an
// unknown name or twice is not measured, so it is refused. A Flate stream that
// does not inflate cleanly is refused too, because pdf.js does not check the
// Adler-32 and would give all its data to the page. An object stream the scan
// cannot open or undo (a predictor) is refused for that. Where a stream ends it
// reads as pdf.js does: at /Length when `endstream` follows there. The one
// disagreement left is a /Length the scan cannot resolve (see the ADR).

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

/**
 * A /Filter or a /F key and the value after it: a name, an array, a reference
 * (`5 0 R`), a dictionary or string opener, or another token such as a number.
 * pdf.js reads the short /F before /Filter for every stream, not only for an
 * inline image.
 */
const FILTER_KEY =
  /\/(Filter|F)(?![^\s()<>[\]{}/%])\s*(\[[^\]]*\]|\/[^\s()<>[\]{}/%]+|\d+\s+\d+\s+R(?![^\s()<>[\]{}/%])|<<|\(|<|[^\s()<>[\]{}/%]+)?/g;

/** A stream's predictor parameters, which the scan does not undo. */
const PARAMS_KEY = /\/(?:DecodeParms|DP)(?![^\s()<>[\]{}/%])/;

/** A /Length and its value: an integer, or a reference to one. */
const LENGTH_KEY =
  /\/Length(?![^\s()<>[\]{}/%])\s*(\d+\s+\d+\s+R(?![^\s()<>[\]{}/%])|[^\s()<>[\]{}/%]+)?/g;

/** `7 0 obj 123 endobj`: an object that is only a number, as a writer leaves a stream's length. */
const NUMBER_OBJECT = /(?<!\d)(\d+)\s+(\d+)\s+obj\s*(\d+)\s*endobj/g;

/** `#41` in a name is the letter A (ISO 32000-1, 7.3.5). */
function unescape(name) {
  return name.replace(/#([0-9a-fA-F]{2})/g, (_, hex) =>
    String.fromCharCode(parseInt(hex, 16)),
  );
}

const isSpace = (byte) =>
  byte === 0x20 || byte === 0x09 || byte === 0x00 || byte === 0x0c;

const isLineEnd = (byte) => byte === 10 || byte === 13;
const isBlank = (byte) => isSpace(byte) || isLineEnd(byte);

/** The most work the search behind a keyword may do in one file, in bytes looked at. */
const COMMENT_WORK = 2_000_000;
/** How many comment lines deep the search goes before it gives up. */
const COMMENT_DEPTH = 256;

/**
 * Whether what comes before `end` ends a dictionary: `>>`, past white space
 * and past comments. pdf.js's lexer skips a comment (from `%` to the end of
 * the line) between `>>` and the keyword. A `%` may also sit in a string, so
 * every one on the line is tried. A search that runs out of work or depth says
 * yes, which only makes the scan refuse a file.
 */
function endsDictionary(buf, end, work, depth) {
  work.left -= 1;
  if (work.left < 0 || depth > COMMENT_DEPTH) return true;
  let i = end - 1;
  while (i >= 0 && isBlank(buf[i])) {
    i -= 1;
    work.left -= 1;
  }
  if (i < 0) return false;
  if (i >= 1 && buf[i] === 0x3e && buf[i - 1] === 0x3e) return true;
  let lineStart = i;
  while (lineStart > 0 && !isLineEnd(buf[lineStart - 1])) {
    lineStart -= 1;
    work.left -= 1;
    if (work.left < 0) return true;
  }
  for (
    let comment = buf.indexOf(0x25, lineStart);
    comment !== -1 && comment <= i;
    comment = buf.indexOf(0x25, comment + 1)
  ) {
    if (endsDictionary(buf, comment, work, depth + 1)) return true;
  }
  return false;
}

/** ( ) < > [ ] { } / % */
const DELIMITERS = new Set([
  0x28, 0x29, 0x3c, 0x3e, 0x5b, 0x5d, 0x7b, 0x7d, 0x2f, 0x25,
]);

/**
 * Whether the word `endstream` is the next token at `at`, past white space and
 * comments, as pdf.js's lexer reads it after a stream's /Length.
 */
function endstreamAt(buf, at) {
  let i = at;
  for (;;) {
    while (i < buf.length && isBlank(buf[i])) i += 1;
    if (buf[i] !== 0x25) break;
    while (i < buf.length && !isLineEnd(buf[i])) i += 1;
  }
  if (!buf.subarray(i, i + END_STREAM.length).equals(END_STREAM)) return false;
  const after = buf[i + END_STREAM.length];
  return after === undefined || isBlank(after) || DELIMITERS.has(after);
}

/** Every object of the file that is only a number, by its number and generation. */
const objectNumbers = (buf) => {
  const found = new Map();
  for (const match of buf.toString("latin1").matchAll(NUMBER_OBJECT)) {
    // The last definition wins, as an incremental update leaves them.
    found.set(`${match[1]} ${match[2]}`, Number(match[3]));
  }
  return found;
};

/**
 * The length a stream's dictionary gives, as pdf.js reads it: the last /Length
 * of the region, which is an integer, or a reference resolved from the objects
 * that are plain numbers in the file's text. Null when there is none, or it
 * cannot be resolved (for example an object inside an object stream), and the
 * stream's end is then searched for.
 */
function lengthOf(dict, numbers) {
  const last = [...dict.matchAll(LENGTH_KEY)].at(-1)?.[1];
  if (last === undefined) return null;
  if (/^\d+$/.test(last))
    return Number.isSafeInteger(Number(last)) ? Number(last) : null;
  const reference = /^(\d+)\s+(\d+)\s+R$/.exec(last);
  if (reference === null) return null;
  return numbers().get(`${reference[1]} ${reference[2]}`) ?? null;
}

/**
 * The streams of a file: the text before each (everything since the last stream
 * ended), where the keyword is, where the data starts and where it ends. pdf.js
 * allows spaces after the keyword and skips to the end of the line, so a keyword
 * that ends a dictionary (past comments) but is not followed by a line end is
 * still a stream, one the scan cannot place: it is marked `odd`.
 */
function* findStreams(buf) {
  let from = 0;
  let previousEnd = 0;
  const work = { left: COMMENT_WORK };
  let numbers = null;
  const resolveNumbers = () => (numbers ??= objectNumbers(buf));
  for (;;) {
    const at = buf.indexOf(STREAM, from);
    if (at === -1) return;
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
    else if (endsDictionary(buf, at, work, 0)) odd = true;
    else continue;
    const text = buf.toString("latin1", previousEnd, at);
    const dict = unescape(text);
    // pdf.js trusts /Length when `endstream` follows where it says.
    const length = odd ? null : lengthOf(dict, resolveNumbers);
    let end;
    if (
      length !== null &&
      start + length <= buf.length &&
      endstreamAt(buf, start + length)
    ) {
      end = start + length;
    } else {
      const stop = buf.indexOf(END_STREAM, start);
      end = stop === -1 ? buf.length : stop;
    }
    yield { at, start, end, odd, text, dict };
    from = end;
    previousEnd = end;
  }
}

/**
 * Whether the value after a /F key makes it a filter. /F is also an
 * annotation's flags (a number) and a file specification (a string or a
 * dictionary), which pdf.js does not read as a filter. A name, an array or a
 * reference might be one, so those count.
 */
const shortKeyIsFilter = (value) =>
  value !== undefined && /^(\[|\/|\d+\s+\d+\s+R$)/.test(value);

/**
 * What a stream's filter comes to: `none`, `flate` (exactly one, which can be
 * measured), `harmless`, or `unknown` (anything else, which must be refused).
 * The text is the whole region before the stream keyword, so a dictionary of
 * any length is seen, and every /Filter and every /F that reads as a filter in
 * it counts. That fails closed in two ways: a signed PDF, whose signature
 * dictionary (`/Filter /Adobe.PPKLite`) comes before a stream in the file, has
 * that stream refused; and a PDF whose only filter key for a stream is `/F`,
 * with an annotation flag `/F 4` before it, is not refused for that flag.
 */
function filterOf(dict) {
  const values = [];
  for (const [, key, value] of dict.matchAll(FILTER_KEY)) {
    if (key === "Filter" || shortKeyIsFilter(value)) values.push(value ?? "");
  }
  if (values.length === 0) return "none";
  if (values.length > 1) return "unknown";
  const names = [...(values[0] ?? "").matchAll(NAME)].map((m) => m[1] ?? "");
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
    regions.push(stream.text);
    previousEnd = stream.end;
    const { dict } = stream;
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
    // A predictor scrambles the inflated bytes, and the scan does not undo it.
    if (objectStream && filter === "flate" && PARAMS_KEY.test(dict)) {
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
      unpackedTooLarge = true;
      if (error?.code !== "ERR_BUFFER_TOO_LARGE") {
        // pdf.js does not check the Adler-32, so a stream that fails here may
        // still give all its data to a page: it is not measured, so it is refused.
        findings.add("unmeasured_stream");
        if (objectStream) {
          unscanned = true;
          findings.add("unscanned_object_stream");
        }
      }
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
