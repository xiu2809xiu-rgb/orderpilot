import { describe, expect, it } from "vitest";
import { HELP_ASKED } from "./help-asked.js";
import {
  HELP_ANSWERS,
  helpTopic,
  searchHelp,
  type HelpTopicId,
} from "./index.js";

// How well the search does on questions that it has not read (ADR 0127). They
// were written by language models that played somebody who tries the demo, a
// finance officer at the end of a month and a coordinator on a late shift, none
// of whom saw the guide. Two more said which page answers each. The guide will
// never find every one of them, so the tests below ask for a share: a change
// that finds fewer has made the search or the guide worse for everybody.

/** A question, and the pages that answer it. */
const COVERED: readonly (readonly [string, HelpTopicId, ...HelpTopicId[]])[] = [
  ["what is this app actually for? I just landed on it", "what-for"],
  [
    "a customer emailed us their order as a pdf, where do i put it",
    "upload-document",
  ],
  [
    "can i just take a photo of a paper order with my phone and upload it",
    "file-types",
    "upload-document",
  ],
  [
    "why does it say the AI is not sure about some of the boxes and what am i supposed to do about it",
    "check-fields",
  ],
  ["it guessed the wrong kind of docment, how to change", "confirm-type"],
  ["how do I type an order in myself if there is no file", "enter-order"],
  [
    "I typed the wrong quantity on one line and already saved it. can I still fix it or is it locked now?",
    "change-order",
  ],
  ["delete order", "void-order", "cancel-order"],
  [
    "I uploaded the wrong file by mistake and now I cant find a way to get rid of it",
    "delete-upload",
  ],
  ["what am I supposed to do today", "my-tasks"],
  [
    "this order seems stuck. who is holding it and what happens next?",
    "order-progress",
    "team-tasks",
  ],
  [
    "customer wants more than we have in stock, what now",
    "ask-revised-po",
    "stock-check",
  ],
  ["where do i see whether they have paid already", "order-progress"],
  ["how to make the bill to send the customer before they pay", "pi-sent"],
  ["why are the bank account numbers all stars", "hidden-values"],
  ["can you pay the supplier for me", "pay-vendor"],
  ["send this email to the customer now pls", "message-customer"],
  ["where is the parcel right now, show me the courier on a map", "not-done"],
  ["can it convert the prices into my own currency", "not-done"],
  ["search order by customer name", "find-record", "order-progress"],
  [
    "how do i hide the colums i dont care about and keep it like that for next time",
    "choose-columns",
    "saved-views",
  ],
  [
    "I need the list of orders in excel to show my boss, possible?",
    "export-list",
  ],
  [
    "the red warning saying two papers dont match - where do I look to see what is different",
    "checks",
  ],
  ["can I talk to you with my voice instead of typing", "dictate"],
  [
    "are your answers from a real AI or are they made up in advance? how do I know",
    "spark-sources",
  ],
  ["if I ask you to approve the purchase request will you do it", "ask-spark"],
  [
    "how do I turn on the extra code from my phone when signing in",
    "two-step-on",
  ],
  [
    "I'm only trying this demo, how can I see what the finance person sees",
    "switch-role",
  ],
  ["screen too bright, dark mode?", "theme"],
  ["is there a keybord shortcut for searching", "shortcuts"],
  ["who changed this order and when, I want to see the history", "audit-log"],
  [
    "how do i add a new colleague and choose what they are allowed to do",
    "add-user",
    "change-permissions",
  ],
  [
    "the amount on the invoice doesnt match the PO, where do i see which line is off",
    "checks",
  ],
  [
    "how do i know which orders are stuck waiting for payment",
    "order-progress",
    "late-orders",
  ],
  [
    "bank details show as stars, why cant i see the full account number",
    "hidden-values",
  ],
  ["who approved this purchase and when", "audit-log"],
  ["export overdue orders to excel", "export-list", "late-orders"],
  ["mark customer payment recieved", "confirm-payment"],
  [
    "vendor changed their bank account on the new PI. what happens now, can i still pay",
    "payee",
  ],
  [
    "the ai read the total wrong, how to correct before i confirm",
    "check-fields",
  ],
  ["uploaded the wrong file!! how to delete it", "delete-upload"],
  ["cancel an order that was typed in twice", "void-order", "cancel-order"],
  ["how to key in an order manualy when customer only phoned", "enter-order"],
  [
    "i changed the qty but want to see what it was before",
    "audit-log",
    "po-versions",
  ],
  ["why is the confirm button greyed out", "check-fields"],
  ["exceptions", "checks"],
  ["can spark approve the payment for me, im out of time", "ask-spark"],
  [
    "is what spark tells me correct or do i need to check it",
    "ask-spark",
    "spark-sources",
  ],
  [
    "save this filter so i dont have to set it again every month end",
    "saved-views",
  ],
  ["audit log who changed bank detials", "audit-log"],
  ["screen too bright, dark mode where", "theme"],
  ["set up the 6 digit code on my phone for login", "two-step-on"],
  [
    "im leaving early, how do i show im away and sign out properly",
    "availability",
    "sign-out",
  ],
  [
    "my colleague cannot see the Finance pages, how do i give her access",
    "add-user",
    "change-permissions",
  ],
  ["can the app pay the vendor directly from our bank", "pay-vendor"],
  ["convert this invoice amount to SGD at todays rate", "not-done"],
  [
    "supplier email the packing list just now, where to put it in ah",
    "upload-document",
  ],
  [
    "how to upload a photo of the paper, can use tablet camera or not",
    "file-types",
    "upload-document",
  ],
  ["upload say file not accepted, what type also can one", "file-types"],
  [
    "the thing read wrong qty from the PO, how i change before confirm",
    "check-fields",
  ],
  ["why some field got low percent, must i check all of them", "check-fields"],
  ["uplaod wrong file liao, can delete or not", "delete-upload"],
  [
    "customer PO come by whatsapp, how to key in the order myself",
    "enter-order",
  ],
  [
    "customer say change qty after i submit already, still can edit?",
    "revise-po",
    "change-order",
  ],
  ["cancel order", "cancel-order", "void-order"],
  ["so this order now stuck where, who must do next", "order-progress"],
  ["my pending jobs for tonight see where", "my-tasks"],
  ["why cannot pack yet, payment havent come in is it", "pack-order"],
  [
    "how i know finance confirm the money already",
    "order-progress",
    "pack-order",
  ],
  ["invoice and packing list qty dont tally, what happen now", "checks"],
  ["how to make the invoice for this one", "make-papers"],
  [
    "find order by the customer PO number can or not",
    "find-record",
    "order-progress",
  ],
  [
    "the list too many colums, i only want to see status and date, and save it so next time no need redo",
    "choose-columns",
    "saved-views",
  ],
  ["print the list for the warehouse fellas", "export-list"],
  [
    "can scan the barcode on the carton with tablet to check stock?",
    "not-done",
  ],
  ["where the driver now, got live tracking for the lorry anot", "not-done"],
  [
    "can you help me send the shipping details to customer now",
    "message-customer",
  ],
  ["spark can listen to voice? my hand dirty cannot type", "dictate"],
  [
    "is the answer from real AI or what, can trust bo",
    "spark-sources",
    "ask-spark",
  ],
  [
    "old chat with the assistant gone where, can see back?",
    "spark-conversations",
  ],
  ["forgot my pasword how", "change-details"],
  [
    "lost my phone, the 6 digit code for login cannot get liao, how ah",
    "lost-phone",
  ],
  ["set myself as away, going off shift", "availability", "sign-out"],
  ["screen too glary at night, make it dark", "theme"],
  ["words so small on tablet, can make bigger?", "text-size"],
  ["got chinese language or not, my uncle read english slow", "language"],
  ["how to apply leave for tmr", "availability"],
  ["why i cannot see the Users page, my colleague say she got", "my-access"],
  ["who changed this order just now?? i never touch one", "audit-log"],
  [
    "what does the bank acount show as dots, i need see the full number",
    "hidden-values",
  ],
];

/** What the guide has no page for, and must not pretend to. */
const NOT_COVERED: readonly string[] = [
  "whats a good place for lunch near the office",
  "can I set my own automatic rule so that small orders get approved without anyone",
  "where do i upload a stack of receipts before month end",
  "can i just send this list to my boss straight from here by email",
  "print one page summary of an order to give to the auditor",
  "reconcile our bank statement against the invoices automatically",
  "calculate GST for this quarter and file it",
  "how do i claim my taxi receipt for working late last night",
  "aircon in warehouse spoil, who to call",
];

const pageOf = (question: string): string | undefined => {
  const best = searchHelp(question)[0];
  return best !== undefined && best.score >= HELP_ANSWERS
    ? best.topic.id
    : undefined;
};

/** At least so many of these in a hundred hold, and those that do not are named. */
function expectShare<One>(
  share: number,
  all: readonly One[],
  holds: (one: One) => boolean,
  say: (one: One) => string,
): void {
  const wrong = all.filter((one) => !holds(one));
  const held = ((all.length - wrong.length) / all.length) * 100;
  expect(held, wrong.map(say).join("\n")).toBeGreaterThanOrEqual(share);
}

type Covered = (typeof COVERED)[number];
const saysWhere = ([question]: Covered): string =>
  `${question} -> ${pageOf(question) ?? "not sure"}`;

describe("the help guide on questions that it has not read", () => {
  it("answers at least 80 in 100 with the right page", () => {
    expectShare(
      80,
      COVERED,
      ([question, ...pages]) => pages.some((id) => id === pageOf(question)),
      saysWhere,
    );
  });

  it("does not answer more than 8 in 100 with a wrong page", () => {
    expectShare(
      92,
      COVERED,
      ([question, ...pages]) => {
        const answer = pageOf(question);
        return answer === undefined || pages.some((id) => id === answer);
      },
      saysWhere,
    );
  });

  it("has the right page among the first three for 94 in 100", () => {
    expectShare(
      94,
      COVERED,
      ([question, ...pages]) =>
        searchHelp(question)
          .slice(0, 3)
          .some(({ topic }) => pages.some((id) => id === topic.id)),
      saysWhere,
    );
  });

  it("stays silent on 8 in 10 of those that it does not cover", () => {
    expectShare(
      80,
      NOT_COVERED,
      (question) => pageOf(question) === undefined,
      (question) => question,
    );
  });

  it("names only pages that the guide has", () => {
    const ids = COVERED.flatMap(([, ...pages]) => pages);
    expect(ids.filter((id) => helpTopic(id) === undefined)).toEqual([]);
  });

  it("has not read any of them", () => {
    const read = new Set(
      Object.values(HELP_ASKED)
        .flat()
        .map((question) => question.toLowerCase()),
    );
    const known = [...COVERED.map(([question]) => question), ...NOT_COVERED];
    expect(known.filter((one) => read.has(one.toLowerCase()))).toEqual([]);
  });
});
