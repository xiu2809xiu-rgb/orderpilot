import { DOCUMENT_LIMITS, type DocumentRefusal } from "@orderpilot/shared";

export type SniffResult =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly code: Extract<
        DocumentRefusal,
        "empty" | "not_pdf" | "cut_off" | "active_content" | "encrypted"
      >;
      /** The PDF name that was found, from the fixed list below. Never bytes from the file. */
      readonly matched?: string;
    };

const HEADER = Buffer.from("%PDF-");
const TRAILER = Buffer.from("%%EOF");
/** A reader looks for the trailer in the last kilobyte, so a PDF whose `%%EOF` is further back is cut off or padded. */
const TRAILER_WINDOW = 1024;

/**
 * Names that start something on their own when the file is opened, or hide
 * the file from a reader. Matched as whole PDF names, in this order. The
 * three-letter names `/JS` and `/AA` are left out: as whole names they turn
 * up by chance in about 8% of 10 MiB compressed bodies, and a real script or
 * action names `/JavaScript`, `/Launch` or `/SubmitForm` too when it is not
 * compressed. The reader of the next step checks the structure itself.
 */
const ACTIVE_NAMES = [
  "/JavaScript",
  "/Launch",
  "/OpenAction",
  "/EmbeddedFile",
  "/RichMedia",
  "/SubmitForm",
  "/XFA",
] as const;
const ENCRYPT_NAME = "/Encrypt";

/**
 * A PDF name ends at whitespace or at one of these delimiters (ISO 32000-1,
 * 7.2.2): ( ) < > [ ] { } / %. Whitespace is space, tab, CR, LF, FF and NUL.
 */
const NAME_END = new Set<number>([
  // ( ) < > [ ] { } / %
  ...[40, 41, 60, 62, 91, 93, 123, 125, 47, 37],
  // NUL, tab, LF, FF, CR, space
  ...[0, 9, 10, 12, 13, 32],
]);

/**
 * True when `name` occurs in the bytes as a whole name: the byte after it ends
 * a name. A bare substring test would refuse `/JSON` for `/JS`, and a file of
 * random bytes (a compressed image) now and then for a three-letter name.
 *
 * The whole-name rule cuts that chance but does not remove it: a three-letter
 * token followed by one of 16 name-ending bytes is about 2^-28 a position in
 * random bytes, about 4% for each such name in a 10 MiB image-heavy body. That
 * is why no three-letter name is in the list. The shortest name in it,
 * `/XFA`, is about 2^-36 a position, under one in four thousand at 10 MiB.
 */
function hasWholeName(bytes: Buffer, name: string): boolean {
  const token = Buffer.from(name, "latin1");
  let from = 0;
  for (;;) {
    const at = bytes.indexOf(token, from);
    if (at === -1) return false;
    const next = bytes[at + token.length];
    // The end of the file ends a name too.
    if (next === undefined || NAME_END.has(next)) return true;
    from = at + 1;
  }
}

/**
 * The fixed checks of a PDF's bytes, cheapest first. It looks at the bytes
 * and never at the file's name or the content type the caller claimed.
 *
 * The scan for active content and encryption is only a first filter. It reads
 * the raw bytes, so a name inside a compressed object stream (PDF 1.5 and
 * later) or written with a hex escape such as `/J#61vaScript` passes it. The
 * reader of the next step, which parses the file, is the real check; this one
 * keeps the plain cases out of storage.
 */
export class PdfSniffer {
  sniff(bytes: Buffer): SniffResult {
    if (bytes.length < DOCUMENT_LIMITS.minBytes) {
      return { ok: false, code: "empty" };
    }
    // Stricter than the specification, which allows junk before the header:
    // a file that does not start as a PDF is something else wearing the name.
    if (!bytes.subarray(0, HEADER.length).equals(HEADER)) {
      return { ok: false, code: "not_pdf" };
    }
    const tail = bytes.subarray(Math.max(0, bytes.length - TRAILER_WINDOW));
    if (!tail.includes(TRAILER)) return { ok: false, code: "cut_off" };

    for (const name of ACTIVE_NAMES) {
      if (hasWholeName(bytes, name)) {
        return { ok: false, code: "active_content", matched: name };
      }
    }
    if (hasWholeName(bytes, ENCRYPT_NAME)) {
      return { ok: false, code: "encrypted", matched: ENCRYPT_NAME };
    }
    return { ok: true };
  }
}
