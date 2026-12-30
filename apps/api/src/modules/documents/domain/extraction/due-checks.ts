import type { PayeeIssuer } from "@orderpilot/shared";
import type { SetChecks } from "./fields-assembler.js";
import type { PoCrossChecks } from "./cross-checks.js";
import type { FieldDraft } from "./priced-field-checks.js";
import { PricedFieldChecks } from "./priced-field-checks.js";

/**
 * The due split of a proforma invoice against itself (A-2, ADR 0096): the
 * amount due now and the balance must add up to the total, to the cent. It is
 * `PoCrossChecks.addsUp` with the two as its "lines" and only a total, so it is
 * exact decimals with no tolerance. A split that does not add up caps both at
 * 0.6, and one that cannot be checked (only one amount is read, or the total
 * is missing) caps the amounts read at 0.85. A check that cannot run never
 * passes. A person decides both whatever this says (the money a document asks
 * for is never confirmed as read), so nothing here confirms.
 */
export class DueChecks {
  constructor(private readonly checks: PoCrossChecks) {}

  apply(drafts: readonly FieldDraft[]): void {
    const of = (key: FieldDraft["key"]) =>
      drafts.find((d) => d.key === key && d.lineIndex === null);
    const due = of("amountDue");
    const balance = of("balanceDue");
    const total = of("total");
    const read = [due, balance].filter(
      (d): d is FieldDraft => d !== undefined && d.value !== null,
    );
    if (read.length === 0) return;
    const [dueValue, balanceValue, totalValue] = [
      due?.value ?? null,
      balance?.value ?? null,
      total?.value ?? null,
    ];
    const sums =
      dueValue === null || balanceValue === null || totalValue === null
        ? null
        : this.checks.addsUp([dueValue, balanceValue], {
            subtotal: null,
            tax: null,
            freight: null,
            total: totalValue,
          }).total;
    if (sums === true) return;
    const cap = sums === false ? "due_does_not_add_up" : "due_not_checked";
    for (const draft of read) draft.caps.push(cap);
  }
}

/** A proforma invoice's checks: those of any priced document, then the due split. Whose paper it is decides whether Spectra may be the customer. */
export class PiFieldChecks implements SetChecks {
  private readonly priced: PricedFieldChecks;
  private readonly due: DueChecks;

  constructor(checks: PoCrossChecks, issuer: PayeeIssuer) {
    this.priced = new PricedFieldChecks(checks, issuer === "VENDOR");
    this.due = new DueChecks(checks);
  }

  /** True when the lines do not add up to what is printed. */
  apply(drafts: readonly FieldDraft[], lineCount: number): boolean {
    const linesDiffer = this.priced.apply(drafts, lineCount);
    this.due.apply(drafts);
    return linesDiffer;
  }
}
