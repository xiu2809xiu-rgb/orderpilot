import type { DraftKind, DraftSubjectType } from "@orderpilot/shared";
import { SIGN_OFF, tidyReference } from "./letter.js";
import {
  revisionBodyOf,
  revisionWordsOf,
  type RevisionSource,
} from "./revision-request.js";

/** What a kind is for. A kind belongs to one subject type. */
interface DraftKindSpec {
  readonly subjectType: DraftSubjectType;
  /** The subject line a blank draft starts with, and the text under it. */
  readonly subjectOf: (reference: string) => string;
  readonly starterOf: (order: RevisionSource) => string;
}

/** What the list of short items may take of a body of 4,000 characters. */
const STARTER_LIST_ROOM = 3000;

const KINDS: Readonly<Record<DraftKind, DraftKindSpec>> = {
  CUSTOMER_ORDER_UPDATE: {
    subjectType: "ORDER",
    subjectOf: (reference) => `Update on your order ${reference}`,
    starterOf: (order) =>
      `Hello,\n\nThis is an update on your order ${tidyReference(order.customerPoReference)}.\n\n(Write the status and the expected ship date here.)\n\n${SIGN_OFF}`,
  },
  CUSTOMER_REVISE_PO: {
    subjectType: "ORDER",
    subjectOf: (reference) => `Please revise your order ${reference}`,
    starterOf: (order) =>
      revisionBodyOf(revisionWordsOf(order, STARTER_LIST_ROOM)),
  },
};

/**
 * The kinds of draft and the subject each belongs to. Only order kinds exist
 * today: an SPR subject is named in the contract and refused until a story
 * adds an SPR kind.
 */
export class DraftKinds {
  /** Whether the subject type has any kind at all, so a draft can be made for it. */
  hasKindsFor(subjectType: DraftSubjectType): boolean {
    return Object.values(KINDS).some((k) => k.subjectType === subjectType);
  }

  /** Whether this kind is written for this subject type. */
  fits(kind: DraftKind, subjectType: DraftSubjectType): boolean {
    return KINDS[kind].subjectType === subjectType;
  }

  /** What a person writing from a blank starts with: a subject and a few plain lines. */
  starterOf(
    kind: DraftKind,
    order: RevisionSource,
  ): { readonly subject: string; readonly body: string } {
    return {
      subject: KINDS[kind].subjectOf(tidyReference(order.customerPoReference)),
      body: KINDS[kind].starterOf(order),
    };
  }
}
