import { DOCUMENT_FIELD_SETS, type PayeeIssuer } from "@orderpilot/shared";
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
  private readonly byIssuer: Readonly<Record<PayeeIssuer, FieldsAssembler>>;

  constructor(parts: AssemblerParts = {}) {
    const checks = parts.checks ?? new PoCrossChecks();
    const forPapersOf = (issuer: PayeeIssuer) =>
      new FieldsAssembler(
        DOCUMENT_FIELD_SETS.PROFORMA_INVOICE,
        new PiFieldChecks(checks, issuer),
        parts,
      );
    this.byIssuer = { OWN: forPapersOf("OWN"), VENDOR: forPapersOf("VENDOR") };
  }

  /** `issuer` is whose paper it is by the page's own words, never by the reader's. */
  assemble(
    answer: PiModelAnswer,
    pages: readonly ReadPage[],
    issuer: PayeeIssuer = "OWN",
  ): FieldsOutcome {
    return this.byIssuer[issuer].assemble(answer, pages);
  }
}
