import {
  DOCUMENT_BLOCKING_WARNINGS,
  DOCUMENT_KEYS_A_PERSON_DECIDES,
} from "@orderpilot/shared";
import type { FoundField } from "./foundFields";
import { lineOf, nameKey } from "./foundFields";
import type { Translate } from "@/lib/translate";

export interface LineState {
  readonly lineIndex: number;
  readonly dropped: boolean;
}

/** The ids of the controls of a row and a line, which focus is sent to by id. */
export const confirmId = (field: FoundField) => `found-confirm-${field.id}`;
export const editId = (field: FoundField) => `found-edit-${field.id}`;
/** Save never takes focus: this one only says which button was pressed. */
export const saveId = (field: FoundField) => `found-save-${field.id}`;
export const reopenId = (field: FoundField) => `found-reopen-${field.id}`;
export const dropId = (lineIndex: number) => `found-drop-${String(lineIndex)}`;
export const restoreId = (lineIndex: number) =>
  `found-restore-${String(lineIndex)}`;
export const CONFIRM_DOCUMENT_ID = "found-confirm-document";
export const REOPEN_DOCUMENT_ID = "found-reopen-document";
export const CONFIRMED_HEADING_ID = "found-confirmed-heading";
/** Where focus goes when the only thing left is the type: the card that holds its buttons. */
export const TYPE_CARD_ID = "document-type-card";
/** The same for who gets paid. */
export const PAYEE_CARD_ID = "document-payee-card";

/** The id of the button whose decision is on its way, or null: there is one at a time. */
export type Running = string | null;

/** A button while a decision is on its way: a ring on the one that was pressed, and the others wait. */
export const whileRunning = (running: Running, id: string) =>
  ({
    progress: running === id ? "working" : "idle",
    disabled: running !== null && running !== id,
  }) as const;

export const isDecided = (field: FoundField) =>
  field.review.status !== "PENDING";

/** The words of a field's name and line, shared by the row, the live region and the buttons. */
export const labelOf = (field: FoundField, t: Translate) => {
  const name = t(nameKey(field.key));
  const line = lineOf(field);
  return line === null ? name : t("found.act.nameLine", { name, line });
};

/** "Unit price, line 2" in the middle of a sentence: "unit price, line 2", but "PO number" keeps its capitals. */
export const midSentence = (label: string) =>
  /^[A-Z][a-z]/.test(label)
    ? `${label.slice(0, 1).toLowerCase()}${label.slice(1)}`
    : label;

/** Money a document asks for is never confirmed as read: the server's copy of this rule reads the same list. */
const ALWAYS_DECIDED: ReadonlySet<string> = new Set(
  DOCUMENT_KEYS_A_PERSON_DECIDES,
);

/**
 * True when the server will not confirm the document until a person decides
 * this field: it is unsure, required, read from hidden text, or has no value.
 * The same rule as the server's, so that the page can say what is left before
 * it asks; the server still has the last word.
 */
export const needsPerson = (field: FoundField) =>
  field.uncertain ||
  field.required ||
  ALWAYS_DECIDED.has(field.key) ||
  field.review.mustBeTyped ||
  field.value === null ||
  field.value === "";

/** Confirm is offered only where there is a value to stand behind and it may be confirmed as it stands. */
export const mayConfirm = (field: FoundField) =>
  !field.review.mustBeTyped && field.value !== null && field.value !== "";

export const droppedLines = (lineStates: readonly LineState[]) =>
  new Set(lineStates.filter((s) => s.dropped).map((s) => s.lineIndex));

export const isDropped = (
  field: FoundField,
  dropped: ReadonlySet<number>,
): boolean => field.lineIndex !== null && dropped.has(field.lineIndex);

/**
 * Who the document asks to be paid: still to decide, decided, or null when
 * nobody has to say, as on every kind of document but a proforma invoice. It is
 * `open` while a person changes the answer that stands: confirming the document
 * then would send off the old one and drop what they typed.
 */
export type PayeeProgress = "left" | "open" | "decided" | null;

/** Whether that question waits for the person: nobody has answered it, or they are changing the answer. */
export const payeeWaits = (payee: PayeeProgress) =>
  payee === "left" || payee === "open";

/** The questions about the document itself, which count beside its fields. */
export interface Questions {
  /** The type of the document is still a draft: it counts as one more thing a person must decide. */
  readonly typeLeft: boolean;
  /**
   * The document has a type to decide at all. A decided one then counts as
   * decided, so pressing Confirm type moves "0 of 11" to "1 of 11", not to
   * "0 of 10".
   */
  readonly typed: boolean;
  readonly payee: PayeeProgress;
}

const NO_QUESTIONS: Questions = { typeLeft: false, typed: false, payee: null };

export const questionsOf = (
  classification: { decision: unknown } | null | undefined,
  payee: PayeeProgress,
): Questions => ({
  typeLeft: classification?.decision === null,
  typed: Boolean(classification),
  payee,
});

/** How many of those questions still wait for a person. */
export const questionsLeft = ({ typeLeft, payee }: Questions) =>
  Number(typeLeft) + Number(payeeWaits(payee));

export interface Progress extends Questions {
  /** Fields that need a person, on the lines that are kept. */
  readonly total: number;
  readonly decided: number;
  /** Those still undecided, in the order the list shows them. */
  readonly left: readonly FoundField[];
  /** How many of those the reader was unsure of: the ones to check first. */
  readonly toCheck: number;
  /** Somebody has decided something: a field, a line, or the type, which comes before who gets paid. */
  readonly begun: boolean;
  /** Clear, optional, undecided fields that Confirm the document confirms as read. */
  readonly asRead: number;
  readonly lineKept: boolean;
}

export function progressOf(
  fields: readonly FoundField[],
  lineStates: readonly LineState[],
  questions: Questions = NO_QUESTIONS,
): Progress {
  const dropped = droppedLines(lineStates);
  const kept = fields.filter((field) => !isDropped(field, dropped));
  const needing = kept.filter(needsPerson);
  const left = listOrder(needing.filter((field) => !isDecided(field)));
  return {
    ...questions,
    total: needing.length,
    decided: needing.length - left.length,
    left,
    toCheck: left.filter((field) => field.uncertain).length,
    begun:
      fields.some(isDecided) ||
      dropped.size > 0 ||
      (questions.typed && !questions.typeLeft),
    asRead: kept.filter((f) => !isDecided(f) && !needsPerson(f)).length,
    lineKept: kept.some((field) => field.lineIndex !== null),
  };
}

/**
 * The fields in the order the list shows them: the ones to check first, then
 * the rest, each in the server's order. Focus after a decision follows it.
 */
export const listOrder = (fields: readonly FoundField[]) => [
  ...fields.filter((field) => field.uncertain),
  ...fields.filter((field) => !field.uncertain),
];

/** The blocking warning of the document, if it carries one. */
export const blockingWarning = (warnings: readonly string[]) =>
  warnings.find((warning) =>
    (DOCUMENT_BLOCKING_WARNINGS as readonly string[]).includes(warning),
  ) ?? null;

/**
 * The control to focus after a decision: the next field that still needs a
 * person (after `from` in list order, then from the top), its Confirm button or
 * its Edit button when it cannot be confirmed as it stands; with none left,
 * the card of a question about the document itself, then Confirm the document.
 */
export function nextTarget(
  fields: readonly FoundField[],
  lineStates: readonly LineState[],
  from: FoundField | null,
  questions: Questions = NO_QUESTIONS,
): string {
  const { left } = progressOf(fields, lineStates);
  if (left.length === 0) {
    if (questions.typeLeft) return TYPE_CARD_ID;
    return payeeWaits(questions.payee) ? PAYEE_CARD_ID : CONFIRM_DOCUMENT_ID;
  }
  const order = listOrder(fields);
  const at = from ? order.findIndex((field) => field.id === from.id) : -1;
  const ids = new Set(left.map((field) => field.id));
  const next =
    order.slice(at + 1).find((field) => ids.has(field.id)) ??
    order.find((field) => ids.has(field.id));
  if (!next) return CONFIRM_DOCUMENT_ID;
  return mayConfirm(next) ? confirmId(next) : editId(next);
}
