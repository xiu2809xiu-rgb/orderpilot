import {
  PO_DOCUMENT_FIELD_KINDS,
  documentValueCodeOf,
  documentValueSchemaFor,
  type DocumentValueCode,
  type PoDocumentFieldKey,
} from "@orderpilot/shared";
import { ValueNormaliser } from "./value-normaliser.js";

export type CorrectedValue =
  | { readonly ok: true; readonly value: string }
  | { readonly ok: false; readonly code: DocumentValueCode };

/**
 * Judges a value a person typed over a field, and says what is stored. Two
 * steps, in this order: the shape of the text by the schema of its kind in
 * `@orderpilot/shared` (the page's form runs the same one), then the reading
 * of it by the rules that read a printed value, so that a date or an amount is
 * stored the way a read one is ("5 Mar 2026" is "2026-03-05").
 *
 * A value that reads two ways is refused, not guessed (ADR 0078, decision 2): a
 * wrong date that looks right is worse than none. The answer is a code and
 * never the value, so nothing the caller does with it can echo what was typed.
 */
export class CorrectionValue {
  constructor(private readonly normaliser = new ValueNormaliser()) {}

  check(key: PoDocumentFieldKey, typed: string): CorrectedValue {
    const shape = documentValueSchemaFor(key).safeParse(typed);
    if (!shape.success)
      return { ok: false, code: documentValueCodeOf(shape.error) };

    const kind = PO_DOCUMENT_FIELD_KINDS[key];
    const reading = this.normaliser.read(kind, typed);
    if (!reading.ok) return { ok: false, code: reading.problem };
    // "$" alone reads as US dollars, flagged: a person typing it has not said which dollar.
    if (reading.fromSymbol) return { ok: false, code: "currency_ambiguous" };
    return { ok: true, value: reading.value };
  }
}
