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
// differently is a way past it, and the scan does not read comments and strings
// the way pdf.js's lexer does. It fails closed where it can: a stream is
// measured, or refused as unmeasurable, unless its filter is proven free of
// Flate and of any other filter that grows data. The dictionary is read with
// its escapes undone and NUL taken as white space, as pdf.js reads it, under
// both of the keys pdf.js reads (/Filter and the short /F), with comments
// skipped between a key and its value. A filter written as a reference, an
// array that holds anything but names (a reference, a comment, a string), a
// chain, an unknown name or twice is not measured, so it is refused. A Flate
// stream that does not inflate cleanly is refused too, because pdf.js does not
// check the Adler-32 and would give all its data to the page. An object stream
// the scan cannot open or undo (a predictor) is refused for that.
//
// Where a stream is: a `stream` keyword counts only when it follows `>>`, past
// white space and comments. A keyword that may sit in a comment or a string
// (so that it swallows the real stream after it), or a stream whose /Length (any
// of the lengths the region holds, direct or resolved) ends it somewhere other
// than at the first `endstream`, is not placed with certainty and is refused.
// Content streams are searched for an inline image with a filter, which pdf.js
// inflates when it builds the page and the scan cannot measure.
//
// What is left open is written in the ADR: a /Length that cannot be resolved
// from the plain text of the file, and whatever else a second parser misses.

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
const BEGIN_INLINE = Buffer.from("BI");

// A PDF name ends at white space or one of ( ) < > [ ] { } / %. NUL is white
// space too; the text is read with each NUL turned into a space (see `plain`).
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
 * inline image, and its lexer skips comments between a key and its value.
 *
 * An array reads up to the next `]` and no further than the next `[`: the
 * walk to the end of the region that `[^\]]*` made for every key was quadratic
 * on a file of `/F [`. A bare `[` is the fallback, so that an array the scan
 * cannot read as a list of names is still a value, and refused as one.
 */
const FILTER_KEY =
  /\/(Filter|F)(?![^\s()<>[\]{}/%])(?:\s|%[^\r\n]*)*(\[[^\][]*\]|\[|\/[^\s()<>[\]{}/%]+|\d+\s+\d+\s+R(?![^\s()<>[\]{}/%])|<<|\(|<|[^\s()<>[\]{}/%]+)?/g;

/** An array that holds names and nothing else: no reference, comment, string or number. */
const ARRAY_OF_NAMES = /^\[(?:\s*\/[^\s()<>[\]{}/%]+)*\s*\]$/;

/** A stream's predictor parameters, which the scan does not undo. */
const PARAMS_KEY = /\/(?:DecodeParms|DP)(?![^\s()<>[\]{}/%])/;

/** A /Length and its value: an integer, or a reference to one. */
const LENGTH_KEY =
  /\/Length(?![^\s()<>[\]{}/%])(?:\s|%[^\r\n]*)*(\d+\s+\d+\s+R(?![^\s()<>[\]{}/%])|[^\s()<>[\]{}/%]+)?/g;

/** `7 0 obj 123 endobj`: an object that is only a number, as a writer leaves a stream's length. */
const NUMBER_OBJECT = /(?<!\d)(\d+)\s+(\d+)\s+obj\s*(\d+)\s*endobj/g;

/** `#41` in a name is the letter A (ISO 32000-1, 7.3.5). */
function unescape(name) {
  return name.replace(/#([0-9a-fA-F]{2})/g, (_, hex) =>
    String.fromCharCode(parseInt(hex, 16)),
  );
}

/** Text as pdf.js's lexer sees it: NUL is white space, so it ends a name or a key. */
const plain = (text) => text.replaceAll("\0", " ");

const isSpace = (byte) =>
  byte === 0x20 || byte === 0x09 || byte === 0x00 || byte === 0x0c;

const isLineEnd = (byte) => byte === 10 || byte === 13;
const isBlank = (byte) => isSpace(byte) || isLineEnd(byte);

/** ( ) < > [ ] { } / % */
const DELIMITERS = new Set([
  0x28, 0x29, 0x3c, 0x3e, 0x5b, 0x5d, 0x7b, 0x7d, 0x2f, 0x25,
]);

/** The most work the walks behind a keyword and behind a length, and the look-up of lengths, may do in one file, in steps. */
const WORK = 2_000_000;
/** How many comment lines deep the search goes before it gives up. */
const COMMENT_DEPTH = 256;

/**
 * Whether what comes before `end` ends a dictionary: `>>`, past white space
 * and past comments. pdf.js's lexer skips a comment (from `%` to the end of
 * the line) between `>>` and the keyword. A `%` may also sit in a string, and
 * a `>>` in a comment or a string looks like a real one, so this answers yes
 * when it cannot tell: the caller checks the stream it places afterwards. A
 * search that runs out of work or depth says yes too, which only makes the
 * scan refuse a file.
 */
function endsDictionary(buf, end, work, depth) {
  work.left -= 1;
  if (work.left < 0 || depth > COMMENT_DEPTH) return true;
  let i = end - 1;
  while (i >= 0 && isBlank(buf[i])) {
    i -= 1;
    work.left -= 1;
    if (work.left < 0) return true;
  }
  if (i < 0) return false;
  if (i >= 1 && buf[i] === 0x3e && buf[i - 1] === 0x3e) return true;
  let lineStart = i;
  while (lineStart > 0 && !isLineEnd(buf[lineStart - 1])) {
    lineStart -= 1;
    work.left -= 1;
    if (work.left < 0) return true;
  }
  // Only up to `i`: a search for the next `%` could run to the end of the file
  // for every keyword, and was not counted.
  for (let at = lineStart; at <= i; at += 1) {
    if (buf[at] === 0x25 && endsDictionary(buf, at, work, depth + 1))
      return true;
  }
  return false;
}

/**
 * Where the word `endstream` is when it is the next token at `at`, past white
 * space and comments, as pdf.js's lexer reads it after a stream's /Length.
 * -1 when it is not there, and null when the walk used up the file's work: a
 * run of comment lines can be walked again by every stream that points at it.
 */
function endstreamAt(buf, at, work) {
  work.left -= 1;
  let i = at;
  for (;;) {
    while (i < buf.length && isBlank(buf[i])) {
      i += 1;
      work.left -= 1;
    }
    if (work.left < 0) return null;
    if (buf[i] !== 0x25) break;
    while (i < buf.length && !isLineEnd(buf[i])) {
      i += 1;
      work.left -= 1;
    }
    if (work.left < 0) return null;
  }
  if (!buf.subarray(i, i + END_STREAM.length).equals(END_STREAM)) return -1;
  const after = buf[i + END_STREAM.length];
  const ends = after === undefined || isBlank(after) || DELIMITERS.has(after);
  return ends ? i : -1;
}

/**
 * Every object of the file that is only a number, by its number and
 * generation, with every definition there is: a second one in a comment, a
 * string or an update must not hide the first. The file's table of objects is
 * not consulted, so the scan cannot tell which one pdf.js would follow.
 */
const objectNumbers = (buf) => {
  const found = new Map();
  for (const match of plain(buf.toString("latin1")).matchAll(NUMBER_OBJECT)) {
    const key = `${match[1]} ${match[2]}`;
    const values = found.get(key);
    if (values === undefined) found.set(key, [Number(match[3])]);
    else values.push(Number(match[3]));
  }
  return found;
};

/**
 * Every length the region before a stream gives, as numbers: each /Length it
 * holds (the stream's own, one in a comment, one in a nested dictionary or in
 * a string, because the scan cannot tell them apart), and for a reference,
 * each definition of its object. pdf.js uses one of them. A /Length that is a
 * reference nothing in the plain text of the file defines adds none.
 *
 * Each reference is looked up once, and every key and every definition looked
 * at is charged to the file's work: many keys that point at an object with many
 * definitions would otherwise cost their product. Null when the work runs out,
 * which makes the stream one the scan cannot place.
 */
function lengthsOf(dict, numbers, work) {
  const found = new Set();
  const looked = new Set();
  for (const [, value] of dict.matchAll(LENGTH_KEY)) {
    work.left -= 1;
    if (work.left < 0) return null;
    if (value === undefined) continue;
    if (/^\d+$/.test(value)) {
      if (Number.isSafeInteger(Number(value))) found.add(Number(value));
      continue;
    }
    const reference = /^(\d+)\s+(\d+)\s+R$/.exec(value);
    if (reference === null) continue;
    const key = `${reference[1]} ${reference[2]}`;
    if (looked.has(key)) continue;
    looked.add(key);
    for (const length of numbers().get(key) ?? []) {
      work.left -= 1;
      if (work.left < 0) return null;
      found.add(length);
    }
  }
  return found;
}

/**
 * Whether a `stream` keyword that is not the end of `endstream` and sits in
 * [start, end) could be a real one: a line end follows it, or it follows `>>`.
 * A body that holds one is not a body: the keyword that opened it was in a
 * comment or a string, and a real stream is inside.
 */
function holdsKeyword(buf, start, end, work) {
  for (
    let at = buf.indexOf(STREAM, start);
    at !== -1 && at < end;
    at = buf.indexOf(STREAM, at + STREAM.length)
  ) {
    if (at >= END.length && buf.subarray(at - END.length, at).equals(END))
      continue;
    let after = at + STREAM.length;
    while (isSpace(buf[after])) after += 1;
    if (isLineEnd(buf[after]) || endsDictionary(buf, at, work, 0)) return true;
  }
  return false;
}

/**
 * The streams of a file: the text before each (everything since the last stream
 * ended), where the keyword is, where the data starts and where it ends.
 * pdf.js makes a stream only after a dictionary, and allows spaces after the
 * keyword and skips to the end of the line.
 *
 * A stream the scan cannot place with certainty is marked `odd`, and the file
 * is refused for it:
 * - a keyword with text after it on its line (the scan cannot place the data);
 * - a keyword that is accepted because `>>` came before it, but whose body
 *   holds another keyword, so that it was in a comment or a string and swallows
 *   a real stream (`swallowed` then holds the body, which is read for names);
 * - a stream that a /Length of its region ends somewhere other than at the
 *   first `endstream`: pdf.js trusts one length, and the scan cannot tell which
 *   of the lengths is it, nor which stream a longer one would swallow;
 * - any search that used up the work of the file.
 */
function* findStreams(buf) {
  let from = 0;
  let previousEnd = 0;
  const work = { left: WORK };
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
    // Not after a dictionary: a word in a comment or a string, or `upstream`.
    if (!endsDictionary(buf, at, work, 0)) continue;
    let start = at + STREAM.length;
    while (isSpace(buf[start])) start += 1;
    let odd = work.left < 0;
    if (buf[start] === 13 && buf[start + 1] === 10) start += 2;
    else if (buf[start] === 10 || buf[start] === 13) start += 1;
    else odd = true;
    const text = buf.toString("latin1", previousEnd, at);
    const dict = plain(unescape(text));
    const stop = buf.indexOf(END_STREAM, start);
    const end = stop === -1 ? buf.length : stop;
    if (!odd) {
      const lengths = lengthsOf(dict, resolveNumbers, work);
      if (lengths === null) odd = true;
      for (const length of lengths ?? []) {
        if (start + length > buf.length) continue;
        const marker = endstreamAt(buf, start + length, work);
        if (marker === null || (marker !== -1 && marker !== stop)) odd = true;
      }
    }
    let swallowed = null;
    if (!odd && holdsKeyword(buf, start, end, work)) {
      odd = true;
      swallowed = buf.toString("latin1", start, end);
    }
    yield { at, start, end, odd, text, dict, swallowed };
    from = end;
    previousEnd = end;
  }
}

/**
 * Whether the value after a /F key makes it a filter. /F is also an
 * annotation's flags (a number) and a file specification (a string or a
 * dictionary), which pdf.js does not read as a filter. A name, an array or a
 * reference might be one, and so does a /F with no value the scan can read:
 * that is refused, not skipped.
 */
const shortKeyIsFilter = (value) =>
  value === undefined || /^(\[|\/|\d+\s+\d+\s+R$)/.test(value);

/**
 * What a stream's filter comes to: `none`, `flate` (exactly one, which can be
 * measured), `harmless`, or `unknown` (anything else, which must be refused).
 * The text is the whole region before the stream keyword, so a dictionary of
 * any length is seen, and every /Filter and every /F that reads as a filter in
 * it counts. That fails closed in two ways: a signed PDF, whose signature
 * dictionary (`/Filter /Adobe.PPKLite`) comes before a stream in the file, has
 * that stream refused; and a PDF whose only filter key for a stream is `/F`,
 * with an annotation flag `/F 4` before it, is not refused for that flag.
 * An array counts only when it holds names and nothing else, because pdf.js
 * reads a reference in it as a name, and a comment or a string in it can hide
 * a `]` from this text.
 */
function filterOf(dict) {
  const values = [];
  for (const [, key, value] of dict.matchAll(FILTER_KEY)) {
    if (key === "Filter" || shortKeyIsFilter(value)) values.push(value ?? "");
  }
  if (values.length === 0) return "none";
  if (values.length > 1) return "unknown";
  const value = values[0] ?? "";
  if (value.startsWith("[") && !ARRAY_OF_NAMES.test(value)) return "unknown";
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

/** How far into a stream an inline image's dictionary is read: more is not one a page has. */
const INLINE_DICTIONARY_MAX = 4096;

/**
 * Whether a content stream holds an inline image (`BI ... ID`) whose filter is
 * one the scan cannot call harmless: pdf.js inflates it when it builds the
 * page, and a stream dictionary is all the rest of the scan looks at. The
 * dictionary is read up to `ID`, to a byte that is not text, or to a fixed
 * length, so a random stream is cheap to pass; a stream that spends the work
 * of the file on lookalikes is refused.
 */
function hasFilteredInlineImage(bytes, work) {
  let from = 0;
  for (;;) {
    const at = bytes.indexOf(BEGIN_INLINE, from);
    if (at === -1) return false;
    from = at + BEGIN_INLINE.length;
    if (!isBlank(bytes[from])) continue;
    const before = bytes[at - 1];
    if (before !== undefined && !isBlank(before) && !DELIMITERS.has(before))
      continue;
    const limit = Math.min(bytes.length, from + INLINE_DICTIONARY_MAX);
    let i = from;
    while (i < limit) {
      const byte = bytes[i] ?? 0;
      if (
        isBlank(byte) &&
        bytes[i + 1] === 0x49 &&
        bytes[i + 2] === 0x44 &&
        (bytes[i + 3] === undefined || isBlank(bytes[i + 3]))
      )
        break;
      // A control byte is not part of a dictionary a page writes.
      if (byte < 0x20 && !isBlank(byte)) break;
      i += 1;
    }
    work.left -= i - at + 1;
    if (work.left < 0) return true;
    const dictionary = plain(unescape(bytes.toString("latin1", from, i)));
    const filter = filterOf(dictionary);
    if (filter === "flate" || filter === "unknown") return true;
    from = Math.max(from, i);
  }
}

const WIDTH_KEY = /\/Width(?![^\s()<>[\]{}/%])\s*(\d+)/g;
const HEIGHT_KEY = /\/Height(?![^\s()<>[\]{}/%])\s*(\d+)/g;

/** The pixels an image stream's dictionary declares: the largest width times the largest height the region holds. */
function declaredPixels(dict) {
  let width = 0;
  let height = 0;
  for (const m of dict.matchAll(WIDTH_KEY))
    width = Math.max(width, Number(m[1]));
  for (const m of dict.matchAll(HEIGHT_KEY))
    height = Math.max(height, Number(m[1]));
  return width * height;
}

/** Whether the filter of a stream holds the JPEG filter: alone, or in a chain the scan cannot undo. */
function jpegFilter(dict) {
  let found = "none";
  for (const [, key, value] of dict.matchAll(FILTER_KEY)) {
    if (key !== "Filter" && !shortKeyIsFilter(value)) continue;
    const names = [...(value ?? "").matchAll(NAME)].map((m) => m[1] ?? "");
    if (!names.some((n) => n === "DCTDecode" || n === "DCT")) continue;
    if (names.length > 1) return "chained";
    found = "alone";
  }
  return found;
}

/**
 * The pixels a JPEG's own frame header declares, which is what pdf.js's
 * decoder allocates: the dictionary's /Width and /Height are not consulted.
 * 0 when no frame header is found, and Infinity for a stream that holds no
 * readable marker walk, so that a file that hides one is refused.
 */
function jpegPixels(body) {
  let at = 2;
  while (at + 9 < body.length) {
    if (body[at] !== 0xff) return Infinity;
    const marker = body[at + 1] ?? 0;
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    // Start of frame, but not the tables DHT (C4), JPG (C8) and DAC (CC).
    if (
      marker >= 0xc0 &&
      marker <= 0xcf &&
      ![0xc4, 0xc8, 0xcc].includes(marker)
    )
      return body.readUInt16BE(at + 5) * body.readUInt16BE(at + 7);
    if (
      marker === 0xd8 ||
      (marker >= 0xd0 && marker <= 0xd7) ||
      marker === 0x01
    ) {
      at += 2;
      continue;
    }
    at += 2 + body.readUInt16BE(at + 2);
  }
  return Infinity;
}

/**
 * @param {Buffer} buf the file
 * @param {{ maxStreamBytes: number, maxUnpackedBytes: number, maxImagePixels?: number }} limits
 *   `maxImagePixels` turns on the check of the size of every image stream, for
 *   the child that draws pages: pdf.js's own `maxImageSize` reads only the
 *   size the main image's dictionary declares, and a JPEG header or a soft
 *   mask can ask for far more.
 * @returns {{ findings: string[], unpackedTooLarge: boolean, unscanned: boolean, imageTooLarge: boolean }}
 *   `unpackedTooLarge` is also true for a stream that cannot be measured.
 */
export function scanStructure(buf, limits) {
  const regions = [];
  const findings = new Set();
  let unpackedTooLarge = false;
  let unscanned = false;
  let imageTooLarge = false;
  let unpacked = 0;
  let previousEnd = 0;
  const inlineWork = { left: WORK };
  const noteInlineImages = (bytes) => {
    if (!hasFilteredInlineImage(bytes, inlineWork)) return;
    unpackedTooLarge = true;
    findings.add("inline_image_filter");
  };
  for (const stream of findStreams(buf)) {
    // The text between streams: objects, dictionaries, the trailer.
    regions.push(stream.text);
    previousEnd = stream.end;
    const { dict } = stream;
    if (stream.swallowed !== null) regions.push(stream.swallowed);
    const filter = stream.odd ? "unknown" : filterOf(dict);
    const objectStream = isObjectStream(dict + (stream.swallowed ?? ""));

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
    if (filter === "none") {
      const body = buf.subarray(stream.start, stream.end);
      if (objectStream) regions.push(body.toString("latin1"));
      noteInlineImages(body);
    }
    if (limits.maxImagePixels !== undefined) {
      const jpeg = jpegFilter(dict);
      const pixels = Math.max(
        declaredPixels(dict),
        jpeg === "alone"
          ? jpegPixels(buf.subarray(stream.start, stream.end))
          : jpeg === "chained"
            ? Infinity
            : 0,
      );
      if (pixels > limits.maxImagePixels) {
        imageTooLarge = true;
        findings.add("oversized_image");
      }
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
      noteInlineImages(out);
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
    for (const match of plain(text).matchAll(NAME)) {
      const finding = NAMES.get(unescape(match[1] ?? ""));
      if (finding !== undefined) findings.add(finding);
    }
  }
  return {
    findings: [...findings],
    unpackedTooLarge,
    unscanned,
    imageTooLarge,
  };
}
