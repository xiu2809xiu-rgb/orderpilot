import { parseReservedAddress } from "../modules/mail/domain/reserved-address.js";
import type { Env } from "./env.schema.js";

/** The sender of every message, and the one place the mail server's address is held. */
export interface MailSettings {
  /** False where no Mailpit address is set, except on a developer's machine: the sender then refuses. */
  readonly enabled: boolean;
  readonly disabledReason: "not-configured" | null;
  readonly host: string;
  readonly port: number;
  readonly from: {
    readonly name: string;
    readonly address: string;
    /** The domain of the address: the Message-ID ends with it. */
    readonly domain: string;
  };
  /** The one deadline of one send. */
  readonly timeoutMs: number;
}

const NAME_MAX = 64;
const NAME_FORBIDDEN = '"<>,;\\';

function isPlainName(name: string): boolean {
  if (name.length > NAME_MAX) return false;
  for (let i = 0; i < name.length; i += 1) {
    const code = name.charCodeAt(i);
    // Printable ASCII only: a CR, an LF or a NUL in a name would be a header.
    if (code < 32 || code > 126) return false;
    if (NAME_FORBIDDEN.includes(name.charAt(i))) return false;
  }
  return true;
}

/**
 * `address` or `Name <address>`, with the address on a reserved test domain.
 * Plain character tests, never a pattern built from a string. Null for
 * anything else: the schema turns that into a message that names the variable
 * and never quotes the value.
 */
export function parseSender(
  text: string,
): { name: string; address: string; domain: string } | null {
  const trimmed = text.trim();
  const open = trimmed.indexOf("<");
  let name = "";
  let addressText = trimmed;
  if (open >= 0) {
    if (!trimmed.endsWith(">") || trimmed.slice(open + 1).includes("<")) {
      return null;
    }
    name = trimmed.slice(0, open).trim();
    addressText = trimmed.slice(open + 1, trimmed.length - 1);
  }
  if (!isPlainName(name)) return null;
  const parsed = parseReservedAddress(addressText);
  if (!parsed.ok) return null;
  return { name, address: parsed.address, domain: parsed.domain };
}

/**
 * The sender's settings from a parsed environment. The schema has already
 * checked the host and the sender, so a failure here is a bug, not input.
 *
 * A developer's machine runs a Mailpit, so an address that is not set means that
 * one. Anywhere else it means that this stack has no test inbox, and nothing is
 * sent (ADR 0104). The live demo had none and offered a Send that failed every
 * time (#812). There is no switch, so no flag can be left on by mistake.
 */
export function buildMailSettings(env: Env): MailSettings {
  const from = parseSender(env.SMTP_FROM);
  if (from === null) throw new Error("The SMTP_FROM setting was not checked.");
  const enabled = env.APP_ENV === "local" || env.SMTP_HOST !== undefined;
  return {
    enabled,
    disabledReason: enabled ? null : "not-configured",
    host: env.SMTP_HOST ?? "127.0.0.1",
    port: env.SMTP_PORT,
    from,
    timeoutMs: env.SMTP_TIMEOUT_MS,
  };
}
