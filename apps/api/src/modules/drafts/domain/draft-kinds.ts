import type { DraftKind, DraftSubjectType } from "@orderpilot/shared";

/** What a kind is for. A kind belongs to one subject type. */
interface DraftKindSpec {
  readonly subjectType: DraftSubjectType;
  /** The subject line a blank draft starts with, and the facts the starter text needs. */
  readonly subjectOf: (poRef: string) => string;
  readonly starterOf: (poRef: string) => string;
}

const SIGN_OFF = "Kind regards,\nSpectra Innovations";

const KINDS: Readonly<Record<DraftKind, DraftKindSpec>> = {
  CUSTOMER_ORDER_UPDATE: {
    subjectType: "ORDER",
    subjectOf: (poRef) => `Update on your order ${poRef}`,
    starterOf: (poRef) =>
      `Hello,\n\nThis is an update on your order ${poRef}.\n\n(Write the status and the expected ship date here.)\n\n${SIGN_OFF}`,
  },
  CUSTOMER_REVISE_PO: {
    subjectType: "ORDER",
    subjectOf: (poRef) => `Please revise your order ${poRef}`,
    starterOf: (poRef) =>
      `Hello,\n\nWe cannot supply all of the quantity on your order ${poRef} from the stock we have. Please send a revised PO for the quantity available.\n\n(List the items and the quantities available here.)\n\n${SIGN_OFF}`,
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
    poRef: string,
  ): { readonly subject: string; readonly body: string } {
    return {
      subject: KINDS[kind].subjectOf(poRef),
      body: KINDS[kind].starterOf(poRef),
    };
  }
}
