import type { DocumentFieldKey } from "@orderpilot/shared";
import type { PoCrossChecks } from "./cross-checks.js";
import { sameTextInTwoLines } from "./draft-text-checks.js";
import type { SetChecks } from "./fields-assembler.js";
import type { FieldDraft } from "./priced-field-checks.js";

/**
 * The checks of a packing list against itself (A-2, ADR 0096): the quantities
 * of its lines must add up to its total quantity, a line's numbers must sit on
 * the rows of its own part number, and the consignee is never Spectra. Each
 * can only add a cap or a confirmation, and none changes a value. A packing
 * list has no price, so a line is never multiplied and its quantity is never
 * capped as "not checked": the sum is the only arithmetic it has.
 *
 * The sum is `PoCrossChecks.addsUp` with the quantities as its "lines" and
 * only a total, so it is exact decimals with no tolerance.
 */
export class PackedFieldChecks implements SetChecks {
  constructor(private readonly checks: PoCrossChecks) {}

  /** True when the quantities do not add up to the printed total. */
  apply(drafts: readonly FieldDraft[], lineCount: number): boolean {
    const at = (key: DocumentFieldKey, line: number | null) =>
      drafts.find((d) => d.key === key && d.lineIndex === line);
    for (let line = 0; line < lineCount; line++) this.checkRows(drafts, line);
    sameTextInTwoLines(drafts);
    const customer = at("customerName", null);
    if (this.checks.namesSupplier(customer?.value ?? null)) {
      customer?.caps.push("customer_is_supplier");
    }
    return this.checkTotal(drafts, lineCount);
  }

  /** A line's quantity must be printed on the rows of its own part number and description. */
  private checkRows(drafts: readonly FieldDraft[], line: number): void {
    const of = (key: DocumentFieldKey) =>
      drafts.find((d) => d.key === key && d.lineIndex === line);
    const [part, description, quantity] = [
      of("lines.partNumber"),
      of("lines.description"),
      of("lines.quantity"),
    ];
    const own = [part, description].flatMap((d) => d?.evidence.spots ?? []);
    const others = quantity?.evidence.spots ?? [];
    if (this.checks.rowsAgree(own, others) === false) {
      for (const draft of [part, quantity])
        draft?.caps.push("line_rows_differ");
    }
  }

  private checkTotal(
    drafts: readonly FieldDraft[],
    lineCount: number,
  ): boolean {
    const total = drafts.find(
      (d) => d.key === "totalQuantity" && d.lineIndex === null,
    );
    const quantities = Array.from({ length: lineCount }, (_, line) =>
      drafts.find((d) => d.key === "lines.quantity" && d.lineIndex === line),
    );
    const result = this.checks.addsUp(
      quantities.map((d) => d?.value ?? null),
      { subtotal: null, tax: null, freight: null, total: total?.value ?? null },
    );
    if (result.linesComparedWith === null || result.total === null) {
      if (total !== undefined && total.value !== null) {
        total.caps.push("total_not_checked");
      }
      return false;
    }
    if (result.total) {
      total?.confirms.push("total_adds_up");
      return false;
    }
    total?.caps.push("total_does_not_add_up");
    for (const draft of quantities) draft?.caps.push("total_does_not_add_up");
    return true;
  }
}
