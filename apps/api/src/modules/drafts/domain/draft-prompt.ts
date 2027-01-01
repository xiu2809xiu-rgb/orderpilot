import type { DraftKind } from "@orderpilot/shared";
import {
  DRAFT_AI_BODY_MAX_LENGTH,
  draftBodySchema,
  draftSubjectLineSchema,
  formatQuantity,
} from "@orderpilot/shared";
import { z } from "zod";
import { dayInWords, type CustomerWords } from "./customer-words.js";
import type { DraftSourceOrder } from "./draft-order.js";
import { oneLine, tidyReference } from "./letter.js";
import { withoutWords } from "./own-words.js";
import { revisionWordsOf, type RevisionWords } from "./revision-request.js";

export const DRAFT_FEATURE = "draft-message";
export const DRAFT_PROMPT_VERSION = "draft-message.v3";
/** What the fenced block of facts is called, for the gateway's fence and for the mock script that reads it. */
export const DRAFT_FACTS_LABEL = "document:order-facts";

/**
 * Trusted instructions of ours. The facts of the order go in a fenced block,
 * as data, because a PO line is text from a customer and can hold an
 * instruction (ADR 0100).
 */
export const DRAFT_INSTRUCTIONS = [
  "You draft a short, polite plain-text email from Spectra Innovations to a customer about one order. A person will read it, may change it and decides whether to use it.",
  "Use only the facts in the data block. Do not guess a date, a quantity or a status that it does not give.",
  "In an order update, `status` and `shipping` are written for the customer: keep what they say. When `status` is null, say that the order is being handled. When `shipping` is null, write nothing about shipping.",
  "In a request to revise the PO, `subject`, `reason` and `ask` are written for the customer: keep what they say. Between `reason` and `ask` copy every line of `canSupply` exactly as it stands, each on a line of its own after a dash. Write no other figure anywhere. Ask for nothing else, and offer no part shipment, no later delivery, no other item and no date.",
  "Write in English, at most 150 words without the lines you copy. Plain text only.",
  "Do not write an amount of money, payment terms, bank details, phone numbers or links, and do not promise anything beyond the facts.",
  "Answer with a subject and a body.",
].join("\n");

/**
 * What the model must return. It holds the rules of the stored draft (one
 * line, no NUL, the same limits), so an answer that the database would refuse
 * is an invalid answer here, where the gateway asks again, records the call
 * and stores nothing. A line break in the subject is folded first, as a person
 * would fold it, and is not a reason to throw the answer away.
 */
export const draftAnswerSchema = z.object({
  subject: z
    .string()
    .transform((value) => value.replace(/\s+/g, " ").trim())
    .pipe(draftSubjectLineSchema),
  // Trimmed first, as the service trims it before it stores it: a body of
  // only spaces or line breaks is then empty, an invalid answer here and not a
  // refused insert after the call.
  body: z
    .string()
    .transform((value) => value.trim())
    .pipe(draftBodySchema.max(DRAFT_AI_BODY_MAX_LENGTH)),
});
export type DraftAnswer = z.infer<typeof draftAnswerSchema>;

interface OrderFacts {
  readonly orderNo: string;
  readonly customerNo: string;
  readonly customerName: string | null;
  readonly customerPoReference: string;
  /** In words, such as "17 Dec 2026", as every date in the facts. */
  readonly orderDate: string;
}

/** Whole sentences for the customer, and what is on the order. */
export interface UpdateFacts extends OrderFacts, CustomerWords {
  readonly kind: Extract<DraftKind, "CUSTOMER_ORDER_UPDATE">;
  readonly lines: readonly {
    readonly itemNo: string;
    readonly description: string;
    readonly quantity: string;
  }[];
}

/**
 * The words of the request and nothing more of the order. It waits for the
 * customer, so its ship date would promise too much, and an item that stock
 * covers is no part of the question.
 */
export interface RevisionFacts extends OrderFacts, RevisionWords {
  readonly kind: Extract<DraftKind, "CUSTOMER_REVISE_PO">;
}

export type DraftFacts = UpdateFacts | RevisionFacts;

/** The most lines put in the facts of an update: a long order is cut, and the cut is said. */
export const DRAFT_FACT_LINES = 20;

/** What the list of short items may take of the 2,000 characters of an AI's body. */
const AI_LIST_ROOM = 1000;

/** Everything with a figure that an answer to a request may write. */
const givenIn = (facts: RevisionFacts): string[] =>
  [
    ...facts.canSupply,
    facts.orderNo,
    facts.customerNo,
    facts.customerName ?? "",
    facts.customerPoReference,
    tidyReference(facts.customerPoReference),
    facts.orderDate,
  ].map(oneLine);

export class DraftPrompt {
  factsOf(kind: DraftKind, order: DraftSourceOrder): DraftFacts {
    const facts: OrderFacts = {
      orderNo: order.orderNo,
      customerNo: order.customerNo,
      customerName: order.customerName,
      customerPoReference: order.customerPoReference,
      orderDate: dayInWords(order.orderDate),
    };
    if (kind === "CUSTOMER_REVISE_PO") {
      return { kind, ...facts, ...revisionWordsOf(order, AI_LIST_ROOM) };
    }
    return {
      kind,
      ...facts,
      status: order.told.status,
      shipping: order.told.shipping,
      lines: order.lines.slice(0, DRAFT_FACT_LINES).map((line) => ({
        itemNo: line.itemNo,
        description: oneLine(line.description),
        quantity: formatQuantity(line.quantity),
      })),
    };
  }

  /** The block the model is given as data. */
  documentOf(facts: DraftFacts): { label: string; text: string } {
    return { label: DRAFT_FACTS_LABEL, text: JSON.stringify(facts, null, 2) };
  }

  /**
   * What an answer to these facts must be. A request to revise the PO has to
   * hold every line it was given and no other figure, or the gateway asks
   * again: a quantity that a customer reads is ours, never one that a model
   * changed, left out or added.
   */
  answerSchemaFor(facts: DraftFacts): z.ZodType<DraftAnswer> {
    if (facts.kind !== "CUSTOMER_REVISE_PO") return draftAnswerSchema;
    const given = givenIn(facts);
    return draftAnswerSchema.superRefine((answer, context) => {
      const refuse = (path: "subject" | "body", hint: string) => {
        context.addIssue({ code: "custom", path: [path], params: { hint } });
      };
      const body = oneLine(answer.body);
      if (facts.canSupply.some((line) => withoutWords(body, [line]) === body)) {
        refuse(
          "body",
          "must hold every line of `canSupply` exactly as it stands",
        );
      }
      for (const [path, text] of [
        ["subject", answer.subject],
        ["body", body],
      ] as const) {
        if (/\p{N}/u.test(withoutWords(text, given))) {
          refuse(path, "must hold no figure that the data block does not give");
        }
      }
    });
  }
}
