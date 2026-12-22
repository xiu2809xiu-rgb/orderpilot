import {
  DOCUMENT_TYPES_READ_NOW,
  isReadable,
  type ClassifiedDocumentType,
  type ReadableDocumentType,
} from "@orderpilot/shared";

/** Whether OrderPilot reads the fields of this type now: the one list the server reads too. */
export const readsNow = (
  type: ClassifiedDocumentType,
): type is ReadableDocumentType =>
  isReadable(type) &&
  (DOCUMENT_TYPES_READ_NOW as readonly string[]).includes(type);

/** The types read now, named with the given words and joined as a list ("a, b and c"). */
export function readsNowNames(
  language: string,
  name: (type: ReadableDocumentType) => string,
): string {
  return new Intl.ListFormat(language, {
    style: "long",
    type: "conjunction",
  }).format(DOCUMENT_TYPES_READ_NOW.map(name));
}

/** The words of a note under the type card, and the types it names. */
export interface TypeNote {
  key:
    | "draft"
    | "readAsOther"
    | "notRead"
    | "confirmedNoFields"
    | "other"
    | "unknown";
  type: ClassifiedDocumentType;
  readAs: ReadableDocumentType | null;
}

/**
 * What a document at rest with a type and no fields to show says about its
 * fields, by state (ADR 0096). `fieldsReadAs` is the type the stored fields
 * were read as, or null while none are stored.
 */
export function typeNoteOf(facts: {
  type: ClassifiedDocumentType;
  decided: boolean;
  confirmed: boolean;
  fieldsReadAs: ReadableDocumentType | null;
}): TypeNote {
  const { type, fieldsReadAs: readAs } = facts;
  const note = (key: TypeNote["key"]): TypeNote => ({ key, type, readAs });
  if (!readsNow(type)) return note(type === "OTHER" ? "unknown" : "other");
  if (!facts.decided) return note("draft");
  if (readAs !== null) return note("readAsOther");
  return note(facts.confirmed ? "confirmedNoFields" : "notRead");
}
