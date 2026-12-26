/**
 * The one reading of an address that mail may go to (ADR 0104). A draft's
 * recipient, an edit of it, the sender of the configuration and the address
 * the sender hands to the mail server all pass through `parseReservedAddress`,
 * so there is no second, looser path, and the last step of a send checks it
 * again whatever its caller did.
 *
 * Nothing is ever delivered to a customer: the address must sit on a domain
 * that is reserved for documentation and tests. The list is written here and
 * not in configuration on purpose, so no setting can add a real domain.
 */

/** Whole domains reserved by RFC 2606, and every name under them. */
const RESERVED_DOMAINS = ["example.com", "example.net", "example.org"] as const;

/** Top-level names reserved by RFC 2606 and RFC 6761. */
const RESERVED_SUFFIXES = [".example", ".test", ".invalid"] as const;

const LOCAL_MAX = 64;
const LABEL_MAX = 63;
const ADDRESS_MAX = 254;

export type ReservedAddressRefusal =
  | "empty"
  | "too-long"
  /** Not exactly one plain address: a display name, a list, a quote, a space, a control character or a letter outside a to z. */
  | "form"
  /** A well-formed address on a domain that is not reserved for tests. */
  | "domain";

export type ReservedAddressParse =
  | {
      readonly ok: true;
      /** Trimmed and lower-cased. */
      readonly address: string;
      readonly domain: string;
    }
  | { readonly ok: false; readonly refusal: ReservedAddressRefusal };

/** The characters of a text one by one, by loop: the text is checked as code units, never as emoji clusters. */
function charsOf(text: string): string[] {
  const chars: string[] = [];
  for (let i = 0; i < text.length; i += 1) chars.push(text.charAt(i));
  return chars;
}

const isLower = (code: number): boolean => code >= 97 && code <= 122;
const isDigit = (code: number): boolean => code >= 48 && code <= 57;

function allowedInLocal(char: string): boolean {
  const code = char.charCodeAt(0);
  return isLower(code) || isDigit(code) || "._+-".includes(char);
}

function allowedInLabel(char: string): boolean {
  const code = char.charCodeAt(0);
  return isLower(code) || isDigit(code) || char === "-";
}

function localIsPlain(local: string): boolean {
  if (local.length < 1 || local.length > LOCAL_MAX) return false;
  if (local.startsWith(".") || local.endsWith(".") || local.includes("..")) {
    return false;
  }
  return charsOf(local).every(allowedInLocal);
}

function domainIsPlain(domain: string): boolean {
  const labels = domain.split(".");
  if (labels.length < 2) return false;
  return labels.every(
    (label) =>
      label.length >= 1 &&
      label.length <= LABEL_MAX &&
      !label.startsWith("-") &&
      !label.endsWith("-") &&
      charsOf(label).every(allowedInLabel),
  );
}

function isReserved(domain: string): boolean {
  return (
    RESERVED_DOMAINS.some(
      (reserved) => domain === reserved || domain.endsWith(`.${reserved}`),
    ) || RESERVED_SUFFIXES.some((suffix) => domain.endsWith(suffix))
  );
}

/** Printable ASCII only, judged before lower-casing: some letters outside a to z lower-case into one inside it. */
function isPrintableAscii(text: string): boolean {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code <= 32 || code >= 127) return false;
  }
  return true;
}

export function parseReservedAddress(input: string): ReservedAddressParse {
  const trimmed = input.trim();
  if (trimmed.length === 0) return { ok: false, refusal: "empty" };
  if (trimmed.length > ADDRESS_MAX) return { ok: false, refusal: "too-long" };
  if (!isPrintableAscii(trimmed)) return { ok: false, refusal: "form" };
  const address = trimmed.toLowerCase();
  const parts = address.split("@");
  const [local, domain] = parts;
  if (
    parts.length !== 2 ||
    local === undefined ||
    domain === undefined ||
    !localIsPlain(local) ||
    !domainIsPlain(domain)
  ) {
    return { ok: false, refusal: "form" };
  }
  if (!isReserved(domain)) return { ok: false, refusal: "domain" };
  return { ok: true, address, domain };
}
