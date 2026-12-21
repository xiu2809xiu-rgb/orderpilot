import { DOCUMENT_LIMITS } from "@orderpilot/shared";
import type { AllowedDocumentType } from "./allowed-types.js";

/** What a document is called when the header has nothing usable left. */
export const FALLBACK_FILE_NAME = "document.pdf";

/**
 * Control characters, and the invisible ones that let a name look like
 * something else: zero-width and soft hyphens, bidirectional marks, and the
 * line and paragraph separators (Unicode categories Cc, Cf, Zl and Zp), plus
 * the default-ignorable code points that are not in those categories (the
 * Hangul and Khmer fillers, the combining grapheme joiner, the variation
 * selectors, the Mongolian ones) and the blank Braille pattern U+2800, which
 * is a symbol and draws as a space. Dropping the variation selector U+FE0F
 * also turns an emoji in a name into its plain form: acceptable for a name
 * that is only shown.
 */
const UNSEEN =
  /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800]/gu;

function decoded(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    // A stray percent sign is a name, not an attack: keep it as sent.
    return raw;
  }
}

/**
 * The display name of an upload, from the `X-File-Name` header. The browser
 * percent-encodes it (a header outside Latin-1 makes `fetch` throw); the
 * server decodes it, drops any folder, control and invisible characters, and
 * keeps 120 characters. It is for display only: the storage key never holds
 * it, and no audit row does.
 */
export function cleanFileName(
  header: string | undefined,
  fallback: string = FALLBACK_FILE_NAME,
): string {
  if (header === undefined) return fallback;
  // Control characters go first, so one cannot hide a separator from the split.
  const text = decoded(header).replace(UNSEEN, "");
  const base = text.split(/[\\/]/).pop() ?? "";
  const tidy = base.replace(/\s+/g, " ").trim();
  // By characters and not UTF-16 units, so a cut never splits a surrogate pair.
  const kept = Array.from(tidy)
    .slice(0, DOCUMENT_LIMITS.fileNameMax)
    .join("")
    .trim();
  return kept.length > 0 ? kept : fallback;
}

/** What a file of this kind is called when the person's name is missing or empty. */
export function fallbackNameFor(type: AllowedDocumentType): string {
  return `document.${type.extension}`;
}

/**
 * The extension a name carries: the letters and digits after its last dot, in
 * lower case. A name with no dot, a dot only at the start, or text with a
 * space after the dot ("report 12.5 final") carries none.
 */
function extensionOf(name: string): string | null {
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return null;
  const after = name.slice(dot + 1);
  return /^[A-Za-z0-9]{1,8}$/.test(after) ? after.toLowerCase() : null;
}

/**
 * Whether a display name agrees with the kind the bytes will be judged as. A
 * name that carries an extension must carry one of the kind's, so `.xlsm`,
 * `.exe` or a PDF's `.png` is refused as the wrong type before the body is
 * read. A name with none passes: the storage key takes its extension from the
 * kind, never from the name.
 */
export function nameFitsType(name: string, type: AllowedDocumentType): boolean {
  const extension = extensionOf(name);
  return extension === null || type.extensions.includes(extension);
}
