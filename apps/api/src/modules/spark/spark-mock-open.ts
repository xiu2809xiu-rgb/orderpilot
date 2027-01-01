import type {
  SparkPageName,
  SparkPlaceName,
  SparkSettingsSection,
} from "@orderpilot/shared";
import { SPARK_UNREADABLE_REPLY } from "./spark-mock-answers.js";
import { kindsIn } from "./mock-question/kinds.js";
import { sentenceOf, wordsOf } from "./mock-question/words.js";
import {
  openResultSchema,
  type OpenRefusal,
} from "./tools/spark-open-results.js";

// The offline mock's reading of "open ...": which place a person named, and the
// sentence for what offer_to_open answered. It reads only the person's own
// question, and every name it can ask for is on the tool's closed list.

/**
 * An instruction to go somewhere, at the start of what was asked. "Which orders
 * are open?" is not one, and neither is "show", which people use to search.
 */
const OPEN_REQUEST =
  /^\s*(?:(?:please|can you|could you|would you)\s+)*(?:open|go to|take me to)\b/i;

// "Open orders", with no article, is also what the home tile calls them. With
// which ones named, it is the search the older rules answer, not an instruction.
const OPEN_ORDERS =
  /^\s*(?:(?:please|can you|could you|would you)\s+)*open\s+orders\b/i;
const WHICH_ORDERS = /\bC-\d{4}\b|\b(?:short|waiting)\b[^.?!]*\bstock\b/i;

const ORDER_NO = /\bSO-[0-9-]{3,20}\b/i;
const ORDER_TAB = /\b(lines|documents|checks|messages|activity|versions)\b/i;
/** The tab that is named, or the one that holds the paper that is: "the invoice of SO-0051". */
function tabIn(named: string): string | undefined {
  const tab = ORDER_TAB.exec(named)?.[1]?.toLowerCase();
  if (tab !== undefined) return tab;
  const papers = kindsIn(sentenceOf(wordsOf(named)));
  return papers.length > 0 ? "documents" : undefined;
}
const UPLOAD_ID =
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i;
const LATEST_UPLOAD = /\b(?:latest|last|newest|recent)\s+upload\b/i;

const RECORD_NUMBERS: readonly (readonly [SparkPlaceName, RegExp])[] = [
  ["item", /\bI-\d{4}\b/i],
  ["customer", /\bC-\d{4}\b/i],
  ["vendor", /\bV-\d{4}\b/i],
];

/** The sections of Settings, read before the pages: "help on orders" is the guide. */
const SECTION_WORDING: readonly (readonly [SparkSettingsSection, RegExp])[] = [
  ["help", /\b(?:help|guide|glossary)\b/i],
  ["shortcuts", /\bshortcuts\b/i],
  ["appearance", /\bappearance\b/i],
  ["privacy", /\bprivacy\b/i],
  ["account", /\bmy account\b|\baccount settings\b/i],
  ["ai", /\bai (?:assistant|settings)\b/i],
  ["health", /\bsystem health\b/i],
  ["pictures", /\bprofile pictures\b/i],
];

/** The first that matches wins, so "orders" comes after the pages said with it. */
const PAGE_WORDING: readonly (readonly [SparkPageName, RegExp])[] = [
  ["tasks", /\btasks?\b/i],
  ["upload", /\bupload\b/i],
  ["documents", /\bdocuments\b/i],
  ["exceptions", /\bexceptions\b/i],
  ["customers", /\bcustomers\b/i],
  ["vendors", /\bvendors\b/i],
  ["items", /\bitems\b/i],
  ["measures", /\b(?:kpis?|measures|insights)\b/i],
  ["users", /\busers\b/i],
  ["roles", /\broles\b/i],
  ["audit", /\baudit\b/i],
  ["monitoring", /\bmonitoring\b/i],
  ["connectors", /\bconnectors\b/i],
  ["settings", /\bsettings\b/i],
  ["orders", /\borders\b/i],
  ["home", /\bhome\b/i],
];

export interface OpenInput {
  readonly place: SparkPlaceName;
  readonly id?: string;
  readonly tab?: string;
  readonly section?: SparkSettingsSection;
  readonly page?: number;
}

export type OpenTarget =
  | { readonly kind: "place"; readonly input: OpenInput }
  | { readonly kind: "latest-upload" }
  | { readonly kind: "unknown" };

const place = (input: OpenInput): OpenTarget => ({ kind: "place", input });

/** What a question asks to be opened, or null when it asks for nothing to be. */
export function openTargetOf(question: string): OpenTarget | null {
  const verb = OPEN_REQUEST.exec(question);
  if (verb === null) return null;
  if (OPEN_ORDERS.test(question) && WHICH_ORDERS.test(question)) return null;
  const named = question.slice(verb[0].length);
  const order = ORDER_NO.exec(named)?.[0];
  if (order !== undefined) {
    const tab = tabIn(named);
    return place({
      place: "order",
      id: order.toUpperCase(),
      ...(tab === undefined ? {} : { tab }),
    });
  }
  const upload = UPLOAD_ID.exec(named)?.[0];
  if (upload !== undefined) {
    const page = /\bpage\s+(\d{1,4})\b/i.exec(named)?.[1];
    return place({
      place: "document",
      id: upload.toLowerCase(),
      ...(page === undefined ? {} : { page: Number(page) }),
    });
  }
  for (const [record, pattern] of RECORD_NUMBERS) {
    const no = pattern.exec(named)?.[0];
    if (no !== undefined) {
      return place({ place: record, id: no.toUpperCase() });
    }
  }
  if (LATEST_UPLOAD.test(named)) return { kind: "latest-upload" };
  const section = SECTION_WORDING.find(([, pattern]) => pattern.test(named));
  if (section !== undefined) {
    return place({ place: "settings", section: section[0] });
  }
  const page = PAGE_WORDING.find(([, pattern]) => pattern.test(named));
  return page === undefined ? { kind: "unknown" } : place({ place: page[0] });
}

export const SPARK_CANNOT_OPEN =
  "I can offer to open a page such as Orders or Customers, an order and one of its tabs, or an item, a customer or a vendor by its number, if your role may open it. Try: Open the orders page.";
/** The same, for a person who is also offered the tools that read their own uploads. */
export const SPARK_CANNOT_OPEN_WITH_UPLOADS =
  "I can offer to open a page such as Orders or Customers, an order and one of its tabs, an item, a customer or a vendor by its number, or one of your own uploads, if your role may open it. Try: Open the orders page.";

const REFUSAL_SENTENCES: Readonly<Record<OpenRefusal, string>> = {
  no_access: "Your role may not open that, so I added no button.",
  not_found:
    "I found nothing with that number to open, so I added no button. I do not guess.",
  needs_id: "Tell me which one by its number, and I can offer to open it.",
  too_many: "There are already three buttons under this answer.",
  not_offered: "I may not offer that upload, so I added no button.",
};

/** What the mock says once offer_to_open has answered: from its result alone. */
export function openSentenceOf(data: unknown): string {
  const parsed = openResultSchema.safeParse(data);
  if (!parsed.success) return SPARK_UNREADABLE_REPLY;
  const result = parsed.data;
  if (!result.offered) return REFUSAL_SENTENCES[result.reason];
  // The web draws a button only where this sign-in can open the place, so none is promised.
  return `I offered to open ${result.label} under this answer. I have not opened anything.`;
}
