import { DOCUMENT_FIELD_SETS } from "@orderpilot/shared";
import { PoCrossChecks } from "./cross-checks.js";
import {
  FieldsAssembler,
  type AssemblerParts,
  type FieldsOutcome,
} from "./fields-assembler.js";
import { PackedFieldChecks } from "./packed-field-checks.js";
import type { PackingListModelAnswer } from "./packing-list-wire-schema.js";
import type { ReadPage } from "./segment-index.js";

// The rules that turn a model's read of a packing list into fields (A-2, ADR
// 0096): the packing list's binding of the one assembler, with its set and its
// checks, as po-extraction.ts binds the PO's.

export class PackingListExtractionAssembler {
  private readonly assembler: FieldsAssembler;

  constructor(parts: AssemblerParts = {}) {
    this.assembler = new FieldsAssembler(
      DOCUMENT_FIELD_SETS.PACKING_LIST,
      new PackedFieldChecks(parts.checks ?? new PoCrossChecks()),
      parts,
    );
  }

  assemble(
    answer: PackingListModelAnswer,
    pages: readonly ReadPage[],
  ): FieldsOutcome {
    return this.assembler.assemble(answer, pages);
  }
}
