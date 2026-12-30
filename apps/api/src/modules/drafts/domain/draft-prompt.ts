import type { DraftKind } from "@orderpilot/shared";
import {
  DRAFT_AI_BODY_MAX_LENGTH,
  draftBodySchema,
  draftSubjectLineSchema,
  formatQuantity,
} from "@orderpilot/shared";
import { z } from "zod";
import { dayInWords } from "./customer-words.js";
import type { DraftSourceOrder } from "./draft-order.js";

export const DRAFT_FEATURE = "draft-message";
export const DRAFT_PROMPT_VERSION = "draft-message.v2";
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
  "Write in English, at most 150 words. Plain text only.",
  "Do not write prices, totals, payment terms, bank details, phone numbers or links, and do not promise anything beyond the facts.",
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

export interface DraftFacts {
  readonly kind: DraftKind;
  readonly orderNo: string;
  readonly customerNo: string;
  readonly customerName: string | null;
  readonly customerPoReference: string;
  /** In words, such as "17 Dec 2026", as every date in the facts. */
  readonly orderDate: string;
  /** Whole sentences for the customer. Only an order update has them. */
  readonly status: string | null;
  readonly shipping: string | null;
  readonly lines: readonly {
    readonly itemNo: string;
    readonly description: string;
    readonly quantity: string;
    readonly availableQuantity: string | null;
  }[];
}

/** The most lines put in the facts: a long order is cut, and the cut is said. */
export const DRAFT_FACT_LINES = 20;

export class DraftPrompt {
  factsOf(kind: DraftKind, order: DraftSourceOrder): DraftFacts {
    // An order whose PO is to be revised waits for the customer, so its ship
    // date would promise too much.
    const told =
      kind === "CUSTOMER_ORDER_UPDATE"
        ? order.told
        : { status: null, shipping: null };
    return {
      kind,
      orderNo: order.orderNo,
      customerNo: order.customerNo,
      customerName: order.customerName,
      customerPoReference: order.customerPoReference,
      orderDate: dayInWords(order.orderDate),
      status: told.status,
      shipping: told.shipping,
      lines: order.lines.slice(0, DRAFT_FACT_LINES).map((line) => ({
        itemNo: line.itemNo,
        description: line.description,
        quantity: formatQuantity(line.quantity),
        availableQuantity:
          line.availableQuantity === null
            ? null
            : formatQuantity(line.availableQuantity),
      })),
    };
  }

  /** The block the model is given as data. */
  documentOf(facts: DraftFacts): { label: string; text: string } {
    return { label: DRAFT_FACTS_LABEL, text: JSON.stringify(facts, null, 2) };
  }
}
