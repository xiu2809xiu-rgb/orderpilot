import { helpWords, MEANING } from "./help-words.js";

/** A word of the trade or of the app, with what the glossary in Settings says of it. */
export interface HelpTerm {
  /** The word's key in the web's glossary. */
  readonly id: string;
  readonly term: string;
  /** What an abbreviation stands for. */
  readonly long?: string;
  readonly meaning: string;
}

/**
 * The glossary, for "What is a PI?" asked of Spark. The web shows the same lines
 * from its own word files, and a test there holds the two together.
 */
export const HELP_TERMS: readonly HelpTerm[] = [
  {
    id: "spr",
    term: "SPR",
    long: "Stock purchase requisition",
    meaning: "A request to buy stock that a management approver decides.",
  },
  {
    id: "po",
    term: "PO",
    long: "Purchase order",
    meaning: "The document a buyer sends to order goods.",
  },
  {
    id: "pi",
    term: "PI",
    long: "Proforma invoice",
    meaning:
      "An invoice sent before payment, with the seller's bank details, so the buyer can pay.",
  },
  {
    id: "packingList",
    term: "Packing list",
    meaning: "The list of what is in each carton of a shipment.",
  },
  {
    id: "awb",
    term: "AWB",
    long: "Air waybill",
    meaning:
      "The shipping document for goods sent by air. Its number tracks the shipment.",
  },
  {
    id: "bl",
    term: "BL",
    long: "Bill of lading",
    meaning: "The shipping document for goods sent by sea.",
  },
  {
    id: "heldAt",
    term: "Held at",
    meaning: "The team that has the order now.",
  },
  {
    id: "shortOnStock",
    term: "Short on stock",
    meaning:
      "There is less stock than the order asks for, so the order is held.",
  },
  {
    id: "businessCentral",
    term: "Business Central",
    meaning:
      "The ERP beside which OrderPilot works. In this demo it is a stand-in.",
  },
];

/**
 * The words whose meaning a question asks for. "What is a PI?" names one, and
 * "How do I send a PI?" none: it does not ask what the word means.
 */
export function helpTermsIn(question: string): readonly HelpTerm[] {
  const asked = new Set(helpWords(question));
  if (!asked.has(MEANING)) return [];
  return HELP_TERMS.filter(({ term, long }) =>
    [term, ...(long === undefined ? [] : [long])].some((name) =>
      helpWords(name).every((word) => asked.has(word)),
    ),
  );
}
