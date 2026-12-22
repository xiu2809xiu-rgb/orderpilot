import { DOCUMENT_FIELD_SETS } from "@orderpilot/shared";
import { PoCrossChecks } from "./cross-checks.js";
import {
  FieldsAssembler,
  type AssemblerParts,
  type FieldsOutcome,
} from "./fields-assembler.js";
import type { PoModelAnswer } from "./po-model-schema.js";
import { PricedFieldChecks } from "./priced-field-checks.js";
import type { ReadPage } from "./segment-index.js";

export type {
  AssemblerParts,
  ExtractedField,
  FieldsOutcome as PoExtractionOutcome,
} from "./fields-assembler.js";

// The rules that turn a model's read of a customer PO into fields (ADR 0078):
// the PO's binding of the one assembler, with the PO's set and checks.

export class PoExtractionAssembler {
  private readonly assembler: FieldsAssembler;

  constructor(parts: AssemblerParts = {}) {
    this.assembler = new FieldsAssembler(
      DOCUMENT_FIELD_SETS.CUSTOMER_PO,
      new PricedFieldChecks(parts.checks ?? new PoCrossChecks()),
      parts,
    );
  }

  assemble(answer: PoModelAnswer, pages: readonly ReadPage[]): FieldsOutcome {
    return this.assembler.assemble(answer, pages);
  }
}
