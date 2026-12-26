import { DOCUMENT_FIELD_SETS } from "@orderpilot/shared";
import { PoCrossChecks } from "./cross-checks.js";
import {
  FieldsAssembler,
  type AssemblerParts,
  type FieldsOutcome,
} from "./fields-assembler.js";
import type { InvoiceModelAnswer } from "./invoice-wire-schema.js";
import { PricedFieldChecks } from "./priced-field-checks.js";
import type { ReadPage } from "./segment-index.js";

// The rules that turn a model's read of an invoice into fields (A-2, ADR
// 0096): the invoice's binding of the one assembler. An invoice prices its
// lines as a PO does and has no due split, so it uses the priced checks alone.

export class InvoiceExtractionAssembler {
  private readonly assembler: FieldsAssembler;

  constructor(parts: AssemblerParts = {}) {
    this.assembler = new FieldsAssembler(
      DOCUMENT_FIELD_SETS.SALES_INVOICE,
      new PricedFieldChecks(parts.checks ?? new PoCrossChecks()),
      parts,
    );
  }

  assemble(
    answer: InvoiceModelAnswer,
    pages: readonly ReadPage[],
  ): FieldsOutcome {
    return this.assembler.assemble(answer, pages);
  }
}
