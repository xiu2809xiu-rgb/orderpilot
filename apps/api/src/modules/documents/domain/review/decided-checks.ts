import type {
  DocumentFieldReason,
  ReadableDocumentType,
} from "@orderpilot/shared";
import { PoCrossChecks } from "../extraction/cross-checks.js";
import type { ReviewField } from "./field-review.js";

/**
 * Runs the checks of a PO against itself again over what the person has
 * decided (ADR 0084), and says which reasons of the first reading no longer
 * hold. The reasons themselves are never rewritten: they say how the reader
 * scored a field, and a field that was only wrong because another was typed
 * wrong is answered as cleared, beside them.
 *
 * Only the checks that depend on values are rerun: a line's quantity times
 * price, the totals, and whether the customer is Spectra itself. The checks
 * that depend on where text sits on the page (rows, the same text in two
 * lines) cannot change by typing, so they keep "from the first reading".
 *
 * A dropped line is out of the totals and out of its own check. A check that
 * cannot run says nothing is cleared: it never counts as a pass.
 *
 * The checks follow the type the fields were read as (A-2, ADR 0096). Only the
 * PO's exist yet: a type with none clears nothing, which is the safe side.
 */
export class DecidedChecks {
  constructor(private readonly checks = new PoCrossChecks()) {}

  /** The cleared reasons of each field that has any, by field id. */
  cleared(
    fields: readonly ReviewField[],
    droppedLines: readonly number[],
    readAs: ReadableDocumentType,
  ): ReadonlyMap<string, readonly DocumentFieldReason[]> {
    if (readAs !== "CUSTOMER_PO") return new Map();
    const result = new Map<string, DocumentFieldReason[]>();
    const clear = (
      field: ReviewField | undefined,
      reason: DocumentFieldReason,
    ) => {
      if (!field?.reasons.includes(reason)) return;
      result.set(field.id, [...(result.get(field.id) ?? []), reason]);
    };
    const dropped = new Set(droppedLines);
    const at = (key: ReviewField["key"], line: number | null) =>
      fields.find((f) => f.key === key && f.lineIndex === line);
    const decided = (field: ReviewField | undefined): string | null =>
      field === undefined
        ? null
        : field.reviewStatus === "PENDING"
          ? field.value
          : field.finalValue;

    const kept = [
      ...new Set(
        fields.flatMap((f) =>
          f.lineIndex !== null && !dropped.has(f.lineIndex)
            ? [f.lineIndex]
            : [],
        ),
      ),
    ].sort((a, b) => a - b);

    for (const line of kept) {
      const numbers = [
        at("lines.quantity", line),
        at("lines.unitPrice", line),
        at("lines.amount", line),
      ];
      const [quantity, unitPrice, amount] = numbers;
      const multiplies = this.checks.multiplies({
        quantity: decided(quantity),
        unitPrice: decided(unitPrice),
        amount: decided(amount),
      });
      for (const field of numbers) {
        if (multiplies === true) clear(field, "line_does_not_multiply");
        if (multiplies !== null) clear(field, "line_not_checked");
      }
    }

    const amounts = kept.map((line) => at("lines.amount", line));
    const subtotal = at("subtotal", null);
    const total = at("total", null);
    const sums = this.checks.addsUp(amounts.map(decided), {
      subtotal: decided(subtotal),
      tax: decided(at("tax", null)),
      freight: decided(at("freight", null)),
      total: decided(total),
    });
    if (sums.linesComparedWith !== null) {
      if (sums.subtotal === true) clear(subtotal, "total_does_not_add_up");
      if (sums.total === true) clear(total, "total_does_not_add_up");
      for (const field of [subtotal, total]) clear(field, "total_not_checked");
      const compared =
        sums.linesComparedWith === "subtotal" ? sums.subtotal : sums.total;
      // The lines were wrong against what is printed only if that very check failed.
      if (compared !== false) {
        for (const field of amounts) clear(field, "total_does_not_add_up");
      }
    }

    const customer = at("customerName", null);
    if (!this.checks.namesSupplier(decided(customer))) {
      clear(customer, "customer_is_supplier");
    }
    return result;
  }
}
