import type {
  ClassifiedDocumentType,
  DocumentSearch,
} from "@orderpilot/shared";
import type { MockToolCallScript } from "../ai/providers/mock-scripts.js";
import { SPARK_UNREADABLE_REPLY } from "./spark-mock-answers.js";
import type { PapersAsked } from "./spark-mock-papers.js";
import { GET_DOCUMENT } from "./tools/get-document.tool.js";
import { OFFER_TO_OPEN } from "./tools/offer-to-open.tool.js";
import { foundResultSchema } from "./tools/spark-found-results.js";

// What the offline mock does with the uploads a search found, and what it says
// of them. The app lists the papers and says how many there are, so the mock
// names only what was asked for, in the person's own words. It never repeats a
// word that stands on a paper.

/** One of them, and several. */
const NAMES: Readonly<
  Record<ClassifiedDocumentType, readonly [string, string]>
> = {
  CUSTOMER_PO: ["PO", "POs"],
  PROFORMA_INVOICE: ["proforma invoice", "proforma invoices"],
  SALES_INVOICE: ["invoice", "invoices"],
  PACKING_LIST: ["packing list", "packing lists"],
  AWB: ["air waybill", "air waybills"],
  BILL_OF_LADING: ["bill of lading", "bills of lading"],
  OTHER: ["other document", "other documents"],
};
const ANY: readonly [string, string] = ["document", "documents"];

const formatOf = (options: Intl.DateTimeFormatOptions) => {
  const format = new Intl.DateTimeFormat("en-GB", {
    ...options,
    timeZone: "UTC",
  });
  return (day: string): string => format.format(new Date(`${day}T00:00:00Z`));
};
const inWords = formatOf({ day: "numeric", month: "long", year: "numeric" });
const monthInWords = formatOf({ month: "long", year: "numeric" });

const nextDay = (day: string): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000)
    .toISOString()
    .slice(0, 10);

/** "dated in December 2026": the days that were searched, so that a person sees which December it was. */
function datedWords({
  documentDateFrom: from,
  documentDateTo: to,
}: DocumentSearch): string {
  if (from === undefined && to === undefined) return "";
  if (from === undefined) return ` dated up to ${inWords(to ?? "")}`;
  if (to === undefined) return ` dated from ${inWords(from)} on`;
  if (from === to) return ` dated ${inWords(from)}`;
  if (from.endsWith("-01-01") && to === `${from.slice(0, 4)}-12-31`) {
    return ` dated in ${from.slice(0, 4)}`;
  }
  const wholeMonth =
    from.endsWith("-01") &&
    from.slice(0, 7) === to.slice(0, 7) &&
    nextDay(to).endsWith("-01");
  return wholeMonth
    ? ` dated in ${monthInWords(from)}`
    : ` dated from ${inWords(from)} to ${inWords(to)}`;
}

/** What was looked for: "packing list for PO 4500123 dated in December 2026". */
function wordsFor(filters: DocumentSearch, many: boolean): string {
  const { search, type, state } = filters;
  const name = (type === undefined ? ANY : NAMES[type])[many ? 1 : 0];
  const about = search === undefined ? "" : ` for ${search}`;
  const paper = `${name}${about}${datedWords(filters)}`;
  switch (state) {
    case "confirmed":
      return `confirmed ${paper}`;
    case "needs_review":
      return `${paper} that still ${many ? "need" : "needs"} checking`;
    case "failed":
      return `${paper} that could not be read`;
    case "reading":
      return `${paper} that ${many ? "are" : "is"} being read`;
    default:
      return paper;
  }
}

const TIME_WORDS: Readonly<Record<PapersAsked["time"], string>> = {
  none: "",
  unclear: " I could not tell which dates you mean, so I left them out.",
  "upload-day":
    " I can search by the date printed on a paper, not by the day it came in.",
};

/** Why something may be missing from what was looked through. */
function whatIsNotKnownYet(
  nothing: {
    readonly lookedThrough: number;
    readonly beingRead: number;
    readonly typeNotConfirmed: number;
  },
  { search, documentDateFrom, documentDateTo }: DocumentSearch,
): string {
  const only = nothing.lookedThrough === 1;
  const reading =
    nothing.beingRead === 0
      ? ""
      : only
        ? " It is still being read."
        : " Some of them are still being read.";
  // The kind and the state of a paper are known without a person.
  const asksWhatIsFiled =
    (search ?? documentDateFrom ?? documentDateTo) !== undefined;
  if (nothing.typeNotConfirmed === 0 || !asksWhatIsFiled) return reading;
  const waits = only
    ? " Nobody has confirmed yet what kind of paper it is, so I do not know its number, company or date."
    : " For some of them nobody has confirmed yet what kind of paper they are, so I do not know their number, company or date.";
  return `${reading}${waits}`;
}

/** The sentence for what find_documents returned. */
export function foundSentenceOf(data: unknown, asked: PapersAsked): string {
  const parsed = foundResultSchema.safeParse(data);
  if (!parsed.success) return SPARK_UNREADABLE_REPLY;
  const result = parsed.data;
  const { filters, then, time } = asked;
  if (!result.found) {
    if ("refused" in result || result.lookedThrough === 0) {
      return result.message;
    }
    const where =
      result.lookedThrough === 1
        ? ". I can look through only one upload."
        : " among the uploads I can look through.";
    return `I found no ${wordsFor(filters, false)}${where}${whatIsNotKnownYet(result, filters)}`;
  }
  const { matched, close, documents } = result;
  const many = matched > 1;
  if (close) return `Nothing matches ${filters.search ?? "that"} exactly.`;
  const which =
    then === "read-only-one" && many
      ? " Tell me which one by its number, and I can read it."
      : "";
  const more = matched > documents.length;
  if (Object.keys(filters).length === 0) {
    const all = many
      ? `These are your ${more ? "newest uploads" : "uploads, the newest first"}.`
      : "This is the one upload I can look through.";
    return `${all}${TIME_WORDS[time]}${which}`;
  }
  const found = more
    ? `I found more ${wordsFor(filters, true)} than I can list here. These are the newest.`
    : `I found ${many ? "these" : "this"} ${wordsFor(filters, many)}.`;
  return `${found}${TIME_WORDS[time]}${which}`;
}

/** What comes after a search: the newest of what was found, or the only one, is read or offered. Null when the list is the answer. */
export function callAfterFound(
  data: unknown,
  { then, page }: PapersAsked,
): MockToolCallScript | null {
  const parsed = foundResultSchema.safeParse(data);
  if (!parsed.success || !parsed.data.found || parsed.data.close) return null;
  const { documents, matched } = parsed.data;
  const [newest] = documents;
  if (newest === undefined || then === "list") return null;
  if (then === "read-only-one" && matched > 1) return null;
  if (then === "offer-newest") {
    return { name: OFFER_TO_OPEN, input: { place: "document", id: newest.id } };
  }
  return {
    name: GET_DOCUMENT,
    input: {
      documentId: newest.id,
      ...(page === undefined ? {} : { page }),
    },
  };
}
