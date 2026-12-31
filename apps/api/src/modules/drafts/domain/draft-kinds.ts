import type { DraftKind, DraftSubjectType } from "@orderpilot/shared";
import { WRITE_STATUS } from "./by-hand.js";
import { SIGN_OFF, tidyReference } from "./letter.js";
import {
  revisionBodyOf,
  revisionWordsOf,
  type RevisionSource,
} from "./revision-request.js";

/** What a person writing from a blank starts with: a subject and a few plain lines. */
interface Starter {
  readonly subject: string;
  readonly body: string;
}

/** What a kind is for. A kind belongs to one subject type. */
interface DraftKindSpec {
  readonly subjectType: DraftSubjectType;
  readonly starterOf: (order: RevisionSource) => Starter;
}

/** What the list of short items may take of a body of 4,000 characters. */
const STARTER_LIST_ROOM = 3000;

const KINDS: Readonly<Record<DraftKind, DraftKindSpec>> = {
  CUSTOMER_ORDER_UPDATE: {
    subjectType: "ORDER",
    starterOf: ({ customerPoReference }) => {
      const reference = tidyReference(customerPoReference);
      return {
        subject: `Update on your order ${reference}`,
        body: `Hello,\n\nThis is an update on your order ${reference}.\n\n${WRITE_STATUS}\n\n${SIGN_OFF}`,
      };
    },
  },
  CUSTOMER_REVISE_PO: {
    subjectType: "ORDER",
    starterOf: (order) => {
      const words = revisionWordsOf(order, STARTER_LIST_ROOM);
      return { subject: words.subject, body: revisionBodyOf(words) };
    },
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

  starterOf(kind: DraftKind, order: RevisionSource): Starter {
    return KINDS[kind].starterOf(order);
  }
}
