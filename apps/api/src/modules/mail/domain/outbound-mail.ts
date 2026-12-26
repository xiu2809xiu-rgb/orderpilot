import { parseReservedAddress } from "./reserved-address.js";

const SUBJECT_MAX = 150;
const TEXT_MAX = 4000;
const MESSAGE_ID_LOCAL_MAX = 200;

export interface OutboundMailInput {
  readonly to: string;
  readonly subject: string;
  readonly text: string;
  readonly messageId: string;
}

/** Which part of the message was refused. Never the value: a refusal row must not carry the text. */
export type OutboundMailRefusal = "to" | "subject" | "text" | "message-id";

export type OutboundMailResult =
  | { readonly ok: true; readonly mail: OutboundMail }
  | { readonly ok: false; readonly refusal: OutboundMailRefusal };

function hasAny(text: string, codes: readonly number[]): boolean {
  for (let i = 0; i < text.length; i += 1) {
    if (codes.includes(text.charCodeAt(i))) return true;
  }
  return false;
}

const CR = 13;
const LF = 10;
const NUL = 0;

function isIdChar(char: string): boolean {
  return (
    (char >= "a" && char <= "z") ||
    (char >= "0" && char <= "9") ||
    char === "." ||
    char === "_" ||
    char === "-"
  );
}

/** `<local@domain>`: one @, a plain local part, and a reserved domain, so a Message-ID cannot name a real host. */
function messageIdIsPlain(id: string): boolean {
  if (!id.startsWith("<") || !id.endsWith(">")) return false;
  const inner = id.slice(1, -1);
  const parts = inner.split("@");
  const [local, domain] = parts;
  if (parts.length !== 2 || local === undefined || domain === undefined) {
    return false;
  }
  if (local.length < 1 || local.length > MESSAGE_ID_LOCAL_MAX) return false;
  for (let i = 0; i < local.length; i += 1) {
    if (!isIdChar(local.charAt(i))) return false;
  }
  const reserved = parseReservedAddress(`a@${domain}`);
  return reserved.ok && reserved.domain === domain;
}

/**
 * The one thing a mailer accepts (ADR 0104). It can only be made by `of`,
 * which checks every part, so no caller can hand a mailer a raw string: the
 * address is on a reserved test domain, the subject is one line, and the
 * text and the Message-ID hold nothing that would add a header. A mailer
 * that takes an OutboundMail therefore never has to trust its caller.
 */
export class OutboundMail {
  private constructor(
    readonly to: string,
    readonly subject: string,
    readonly text: string,
    readonly messageId: string,
  ) {}

  static of(input: OutboundMailInput): OutboundMailResult {
    const to = parseReservedAddress(input.to);
    // A display name or a list would parse as "form" there; the address given
    // must be the plain address itself.
    if (!to.ok || to.address !== input.to) return refused("to");
    if (
      input.subject.length < 1 ||
      input.subject.length > SUBJECT_MAX ||
      hasAny(input.subject, [CR, LF, NUL])
    ) {
      return refused("subject");
    }
    if (
      input.text.length < 1 ||
      input.text.length > TEXT_MAX ||
      hasAny(input.text, [NUL])
    ) {
      return refused("text");
    }
    if (!messageIdIsPlain(input.messageId)) return refused("message-id");
    return {
      ok: true,
      mail: new OutboundMail(
        to.address,
        input.subject,
        input.text,
        input.messageId,
      ),
    };
  }

  /** The same Message-ID for the same draft at the same version, so a repeat is recognisable in the inbox. */
  static messageIdFor(
    draftId: string,
    version: number,
    senderDomain: string,
  ): string {
    return `<draft-${draftId}-v${String(version)}@${senderDomain}>`;
  }
}

function refused(refusal: OutboundMailRefusal): OutboundMailResult {
  return { ok: false, refusal };
}
