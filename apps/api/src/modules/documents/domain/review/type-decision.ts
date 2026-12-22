import {
  DOCUMENT_TYPES_READ_NOW,
  isReadable,
  type ClassifiedDocumentType,
  type DocumentStatus,
  type ReadableDocumentType,
} from "@orderpilot/shared";
import { mustBeChosen, type RoutingFacts } from "../extraction/type-routing.js";

/** What a person's decision about a type reads of the locked row. */
export interface TypeDecisionFacts {
  readonly status: DocumentStatus;
  readonly version: number;
  /** The stored type with the person who decided it, or null for a document read before A-1. */
  readonly classification:
    (RoutingFacts & { readonly decidedById: string | null }) | null;
  /** The type the stored fields were read as, or null while none are stored, whatever type is decided after it. */
  readonly readAs: ReadableDocumentType | null;
  /** The person deciding now. */
  readonly userId: string;
}

export type TypeAction =
  | { readonly action: "confirm" }
  | { readonly action: "change"; readonly type: ClassifiedDocumentType };

export type TypeRefusal =
  "not_in_review" | "not_classified" | "must_be_chosen" | "stale";

export type TypeOutcome =
  /** Nothing to write: the same decision again, answered as it stands. */
  | { readonly kind: "repeat" }
  /** The decision is already as asked, under the version the person saw. */
  | { readonly kind: "same" }
  | {
      readonly kind: "write";
      readonly how: "confirmed" | "changed";
      /** The type decided. */
      readonly type: ClassifiedDocumentType;
      /** The decision it replaces, or the reader's type when none was stored. */
      readonly fromType: ClassifiedDocumentType;
      /** A decision for a type read now, on a document whose fields were never read, starts that type's reader. */
      readonly startsFields: boolean;
    }
  | { readonly kind: "refuse"; readonly code: TypeRefusal };

/**
 * A person's decision about the type of a document (A-1, ADR 0095), as pure
 * choices over the locked row, in the order of the design:
 *
 * 1. the same decision by the same person at the next version is a repeat,
 *    even when the first press moved the document on;
 * 2. the document must be waiting for review, and have a type;
 * 3. a type read from hidden or instruction-like text is chosen, never
 *    confirmed, so one click cannot take what a person may not see;
 * 4. the version must be the one the person saw;
 * 5. a confirm takes the reader's type once, and never puts the AI's draft
 *    back over a decision: after any decision only a change is accepted.
 *
 * It never writes the reader's answer: the caller stores the decision beside it.
 */
export class TypeDecision {
  /** `readNow` is the list of types whose reader is switched on; tests pass their own. */
  constructor(
    private readonly readNow: readonly ReadableDocumentType[] = DOCUMENT_TYPES_READ_NOW,
  ) {}

  decide(
    facts: TypeDecisionFacts,
    action: TypeAction,
    seenVersion: number,
  ): TypeOutcome {
    const stored = facts.classification;
    if (stored !== null && this.isRepeat(facts, stored, action, seenVersion)) {
      return { kind: "repeat" };
    }
    if (facts.status !== "NEEDS_REVIEW") {
      return { kind: "refuse", code: "not_in_review" };
    }
    if (stored === null) return { kind: "refuse", code: "not_classified" };
    if (action.action === "confirm" && mustBeChosen(stored)) {
      return { kind: "refuse", code: "must_be_chosen" };
    }
    if (facts.version !== seenVersion) {
      return { kind: "refuse", code: "stale" };
    }

    if (action.action === "confirm") {
      if (stored.decidedType === null) {
        return this.write("confirmed", stored.type, stored.type, facts);
      }
      // Never the draft back over a decision: the page that sent this is out of date.
      return stored.decidedType === stored.type
        ? { kind: "same" }
        : { kind: "refuse", code: "stale" };
    }
    if (stored.decidedType === action.type) return { kind: "same" };
    return this.write(
      "changed",
      action.type,
      stored.decidedType ?? stored.type,
      facts,
    );
  }

  /**
   * The same person sending the same decision again after it was written: the
   * version has moved by exactly one. A confirm of a type that must be chosen
   * is never a repeat.
   */
  private isRepeat(
    facts: TypeDecisionFacts,
    stored: NonNullable<TypeDecisionFacts["classification"]>,
    action: TypeAction,
    seenVersion: number,
  ): boolean {
    if (
      stored.decidedType === null ||
      stored.decidedById !== facts.userId ||
      facts.version !== seenVersion + 1
    ) {
      return false;
    }
    return action.action === "confirm"
      ? stored.decidedType === stored.type && !mustBeChosen(stored)
      : stored.decidedType === action.type;
  }

  private write(
    how: "confirmed" | "changed",
    type: ClassifiedDocumentType,
    fromType: ClassifiedDocumentType,
    facts: TypeDecisionFacts,
  ): TypeOutcome {
    return {
      kind: "write",
      how,
      type,
      fromType,
      // One extraction per document: a decision never reads fields twice (ADR 0096).
      startsFields:
        isReadable(type) &&
        this.readNow.includes(type) &&
        facts.readAs === null,
    };
  }
}

/**
 * Whether the stored fields of a document are served and decided: some are
 * stored, and the type to act on (the person's decision, or the reader's type
 * while none is decided) is the type they were read as. A document read before
 * A-1 has no type row and serves its fields as it always did (they were read as
 * a customer PO). Stored fields are kept when the type changes, and come back
 * when it is changed back (ADR 0095, ADR 0096).
 */
export function servesFields(document: {
  readonly readAs: ReadableDocumentType | null;
  readonly classification: {
    readonly type: ClassifiedDocumentType;
    readonly decidedType: ClassifiedDocumentType | null;
  } | null;
}): boolean {
  if (document.readAs === null) return false;
  const stored = document.classification;
  if (stored === null) return true;
  return (stored.decidedType ?? stored.type) === document.readAs;
}

/**
 * The check of the field and line routes: a document with no extraction yet
 * still answers field_not_found or line_not_found while its type is a PO's, as
 * before A-2. Only a type other than the one to read now is not_in_review.
 */
export function servesStoredOrNone(
  document: Parameters<typeof servesFields>[0],
): boolean {
  return servesFields({
    ...document,
    readAs: document.readAs ?? "CUSTOMER_PO",
  });
}
