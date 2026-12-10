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

/** How far back from `stream` the dictionary of a stream is looked for. */
const DICT_WINDOW = 4096;

// A PDF name ends at white space or one of ( ) < > [ ] { } / %.
const NAME = /\/([^\s()<>[\]{}/%]+)/g;

/** `#41` in a name is the letter A (ISO 32000-1, 7.3.5). */
function unescape(name) {
  return name.replace(/#([0-9a-fA-F]{2})/g, (_, hex) =>
    String.fromCharCode(parseInt(hex, 16)),
  );
}

/** The streams of a file: where the keyword is, where the data starts and where it ends. */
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
    if (buf[start] === 13 && buf[start + 1] === 10) start += 2;
    else if (buf[start] === 10 || buf[start] === 13) start += 1;
    else continue;
    const stop = buf.indexOf(END_STREAM, start);
    const end = stop === -1 ? buf.length : stop;
    found.push({ at, start, end });
    from = end;
  }
}

/** What the dictionary in front of a stream says, as far as the scan needs it. */
function describe(buf, stream, previousEnd) {
  const objAt = buf.lastIndexOf("obj", stream.at);
  const from = Math.max(objAt + 3, stream.at - DICT_WINDOW, previousEnd);
  const dict = buf.toString("latin1", from, stream.at);
  const filter = /\/Filter\s*(\[[^\]]*\]|\/\w+)/.exec(dict)?.[1] ?? "";
  const filters = filter.match(/\/\w+/g) ?? [];
  return {
    objectStream: /\/Type\s*\/ObjStm/.test(dict),
    // One Flate filter and nothing else: other chains are left to pdf.js.
    flate: filters.length === 1 && filters[0] === "/FlateDecode",
  };
}

/**
 * @param {Buffer} buf the file
 * @param {{ maxStreamBytes: number, maxUnpackedBytes: number }} limits
 * @returns {{ findings: string[], unpackedTooLarge: boolean }}
 */
export function scanStructure(buf, limits) {
  const regions = [];
  let unpackedTooLarge = false;
  let unpacked = 0;
  let previousEnd = 0;
  for (const stream of findStreams(buf)) {
    // The text between streams: objects, dictionaries, the trailer.
    regions.push(buf.toString("latin1", previousEnd, stream.at));
    const kind = describe(buf, stream, previousEnd);
    previousEnd = stream.end;
    if (!kind.flate) continue;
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
      if (kind.objectStream) regions.push(out.toString("latin1"));
    } catch (error) {
      if (error?.code === "ERR_BUFFER_TOO_LARGE") unpackedTooLarge = true;
      // Any other error is a stream that does not inflate: pdf.js will say so.
    }
  }
  regions.push(buf.toString("latin1", previousEnd));

  const findings = new Set();
  for (const text of regions) {
    for (const match of text.matchAll(NAME)) {
      const finding = NAMES.get(unescape(match[1] ?? ""));
      if (finding !== undefined) findings.add(finding);
    }
  }
  return { findings: [...findings], unpackedTooLarge };
}
