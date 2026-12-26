import { DOCUMENT_FIELD_SETS } from "@orderpilot/shared";
import { PoCrossChecks } from "./cross-checks.js";
import { PiFieldChecks } from "./due-checks.js";
import {
  FieldsAssembler,
  type AssemblerParts,
  type FieldsOutcome,
} from "./fields-assembler.js";
import type { PiModelAnswer } from "./pi-wire-schema.js";
import type { ReadPage } from "./segment-index.js";

// The rules that turn a model's read of a proforma invoice into fields (A-2,
// ADR 0096): the PI's binding of the one assembler, with its set and its
// checks, as po-extraction.ts binds the PO's.

export class PiExtractionAssembler {
  private readonly assembler: FieldsAssembler;

  constructor(parts: AssemblerParts = {}) {
    this.assembler = new FieldsAssembler(
      DOCUMENT_FIELD_SETS.PROFORMA_INVOICE,
      new PiFieldChecks(parts.checks ?? new PoCrossChecks()),
      parts,
    );
  }

  assemble(answer: PiModelAnswer, pages: readonly ReadPage[]): FieldsOutcome {
    return this.assembler.assemble(answer, pages);
  }
}
