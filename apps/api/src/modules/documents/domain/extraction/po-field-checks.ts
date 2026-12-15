import type {
  DocumentFieldCertainty,
  DocumentValueKind,
  PoDocumentFieldKey,
} from "@orderpilot/shared";
import type { CheckCap } from "./confidence-scorer.js";
import type { PoCrossChecks } from "./cross-checks.js";
import type { Evidence } from "./evidence-verifier.js";
import type { Reading } from "./reading.js";

/** A printed field with what was read from the page, before the checks of the whole PO. */
export interface FieldDraft {
  readonly key: PoDocumentFieldKey;
  /** The line's number from 0, or null for a header or a total. */
  readonly lineIndex: number | null;
  readonly kind: DocumentValueKind;
  /** The reader's word for this field. */
  readonly certainty: DocumentFieldCertainty;
  readonly evidence: Evidence;
  /** The page's text of the value, or null when it was not found there. */
  readonly printed: string | null;
  /** The reader's own words, kept only for a value not found on the page. */
  readonly claimed: string | null;
  readonly value: string | null;
  readonly reading: Reading | null;
  readonly caps: CheckCap[];
  readonly confirms: ("line_adds_up" | "total_adds_up")[];
}

/**
 * Applies the checks of a PO against itself to its fields: each can only add a
 * cap or a confirmation, and none changes a value (ADR 0078, decision 9).
 */
export class PoFieldChecks {
  constructor(private readonly checks: PoCrossChecks) {}

  /** Adds caps and confirmations to the drafts. True when the lines do not add up to what is printed. */
  apply(drafts: readonly FieldDraft[], lineCount: number): boolean {
    const at = (key: PoDocumentFieldKey, line: number | null) =>
      drafts.find((d) => d.key === key && d.lineIndex === line);
    for (let line = 0; line < lineCount; line++) this.checkLine(drafts, line);
    this.sameTextInTwoLines(drafts);
    const customer = at("customerName", null);
    if (this.checks.namesSupplier(customer?.value ?? null)) {
      customer?.caps.push("customer_is_supplier");
    }
    return this.checkTotals(drafts, lineCount);
  }

  private checkLine(drafts: readonly FieldDraft[], line: number): void {
    const of = (key: PoDocumentFieldKey) =>
      drafts.find((d) => d.key === key && d.lineIndex === line);
    const [part, description] = [
      of("lines.partNumber"),
      of("lines.description"),
    ];
    const numbers = [
      of("lines.quantity"),
      of("lines.unitPrice"),
      of("lines.amount"),
    ];
    const [quantity, unitPrice, amount] = numbers;
    const result = this.checks.multiplies({
      quantity: quantity?.value ?? null,
      unitPrice: unitPrice?.value ?? null,
      amount: amount?.value ?? null,
    });
    for (const draft of numbers) {
      if (draft === undefined) continue;
      if (result === true) draft.confirms.push("line_adds_up");
      else if (result === false) draft.caps.push("line_does_not_multiply");
      else if (draft.value !== null) draft.caps.push("line_not_checked");
    }
    const own = [part, description].flatMap((d) => d?.evidence.spots ?? []);
    const others = numbers.flatMap((d) => d?.evidence.spots ?? []);
    if (this.checks.rowsAgree(own, others) === false) {
      for (const draft of [part, ...numbers])
        draft?.caps.push("line_rows_differ");
    }
  }

  /** One piece of text behind two lines means one was copied into the other. */
  private sameTextInTwoLines(drafts: readonly FieldDraft[]): void {
    const linesOf = new Map<string, Set<number>>();
    for (const draft of drafts) {
      if (draft.lineIndex === null) continue;
      for (const id of draft.evidence.segmentIds) {
        linesOf.set(id, (linesOf.get(id) ?? new Set()).add(draft.lineIndex));
      }
    }
    const repeated = new Set(
      [...linesOf.values()].filter((l) => l.size > 1).flatMap((l) => [...l]),
    );
    for (const draft of drafts) {
      if (draft.lineIndex !== null && repeated.has(draft.lineIndex)) {
        draft.caps.push("same_text_in_two_lines");
      }
    }
  }

  private checkTotals(
    drafts: readonly FieldDraft[],
    lineCount: number,
  ): boolean {
    const of = (key: PoDocumentFieldKey) =>
      drafts.find((d) => d.key === key && d.lineIndex === null);
    const amounts = Array.from({ length: lineCount }, (_, line) =>
      drafts.find((d) => d.key === "lines.amount" && d.lineIndex === line),
    );
    const subtotal = of("subtotal");
    const total = of("total");
    const result = this.checks.addsUp(
      amounts.map((d) => d?.value ?? null),
      {
        subtotal: subtotal?.value ?? null,
        tax: of("tax")?.value ?? null,
        freight: of("freight")?.value ?? null,
        total: total?.value ?? null,
      },
    );
    if (result.linesComparedWith === null) {
      for (const draft of [subtotal, total]) {
        if (draft !== undefined && draft.value !== null) {
          draft.caps.push("total_not_checked");
        }
      }
      return false;
    }
    const verdicts: readonly (readonly [
      FieldDraft | undefined,
      boolean | null,
      "subtotal" | "total",
    ])[] = [
      [subtotal, result.subtotal, "subtotal"],
      [total, result.total, "total"],
    ];
    let linesDiffer = false;
    for (const [draft, matches, name] of verdicts) {
      if (matches === true) draft?.confirms.push("total_adds_up");
      if (matches === false) {
        draft?.caps.push("total_does_not_add_up");
        if (name === result.linesComparedWith) linesDiffer = true;
      }
    }
    if (linesDiffer) {
      for (const draft of amounts) draft?.caps.push("total_does_not_add_up");
    }
    return linesDiffer;
  }
}
