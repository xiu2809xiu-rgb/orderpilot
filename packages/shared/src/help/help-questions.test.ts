import { describe, expect, it } from "vitest";
import {
  HELP_ANSWERS,
  helpTopic,
  searchHelp,
  type HelpTopicId,
} from "./index.js";

// Questions as people type them, with their slips and half sentences. They were
// written by language models that played a new colleague, a busy one and a
// visitor, and that never saw the guide; two more said which page answers each.
// The search was tuned on them, so what they show is that a change of the guide
// or of the search made it no worse. How well it does on questions that nobody
// had tried is in ADR 0127.

/** A question, and the pages that answer it. */
const COVERED: readonly (readonly [string, HelpTopicId, ...HelpTopicId[]])[] = [
  ["how do i put a PO that came by email into the system", "upload-document"],
  [
    "can the app just pull the PO straight from my outlook inbox so i dont have to download it",
    "upload-document",
  ],
  [
    "customer sent a photo of their order taken on a phone, will it read that?",
    "file-types",
  ],
  ["what file types can i uplaod", "file-types"],
  ["I uploaded the wrong file, how do I get rid of it", "delete-upload"],
  [
    "the AI got the quantity wrong on one line, where do i fix it before confirming",
    "check-fields",
  ],
  [
    "what does the percentage next to each field mean, do i need to check the ones that are low",
    "check-fields",
  ],
  [
    "it says this is a packing list but its actually a purchase order, how to change",
    "confirm-type",
  ],
  [
    "confirmed the document already but spotted a mistake, can i still edit",
    "reopen-document",
  ],
  ["where do i click to turn the checked PO into an order", "order-from-po"],
  [
    "Order is on hold bcos not enough stock. what am i supposed to do now",
    "ask-revised-po",
    "revise-po",
  ],
  ["make proforma invoice", "pi-sent"],
  ["the button to generate the PI is greyed out, why??", "pi-sent"],
  [
    "how do i know whether the customer has paid yet so the warehouse can start packing",
    "order-progress",
    "confirm-payment",
  ],
  [
    "can I key in the payment myself if the customer emailed me the bank slip",
    "confirm-payment",
  ],
  [
    "does the app send the email to the customer for me or do i copy and paste it",
    "message-customer",
    "pi-sent",
  ],
  [
    "draft a reminder email in chinese for a late paying customer",
    "message-customer",
  ],
  ["how to pass a purchase req to the bosses for approval", "raise-spr"],
  [
    "one of the approvers is on leave, can i choose who covers for them",
    "decide-spr",
  ],
  [
    "sent the SPR yesterday and nobody has approved, do i need to chase them",
    "raise-spr",
    "decide-spr",
  ],
  ["why are the bank numbers showing as stars", "hidden-values"],
  ["export orders excel", "export-list"],
  [
    "is there a way to save my filters so i dont set them up every morning, i only want to see the orders for my customers that are still waiting on something from me",
    "saved-views",
  ],
  ["wheres the history of who changed this order", "audit-log"],
  ["how do i tell people im on leave next week", "availability"],
  ["dark mode", "theme"],
  ["shortcut key to serch for an order", "shortcuts", "find-record"],
  ["can Spark send the PI for me", "ask-spark", "pi-sent"],
  ["i forgot my password and cant log in, how to reset it", "change-details"],
  [
    "how do i raise a purchase requisition for stock thats running low",
    "raise-spr",
  ],
  ["stock on hand vs available, whats the difference", "item-stock"],
  ["show only my brands items", "filter-list"],
  ["why cant i see the cost price, its just dots", "hidden-values"],
  [
    "my SPR got approved, what do i do now to order from the vendor",
    "vendor-po",
  ],
  [
    "vendor makes us key the PO into their own website. where do i put their ref number",
    "vendor-po",
  ],
  ["can i email the PO to the vendor straight from here", "vendor-po"],
  ["export stock list excel", "export-list"],
  ["vendor bank acount changed, where do i update it", "change-records"],
  [
    "is my requisition still waiting? who has it now",
    "order-progress",
    "raise-spr",
  ],
  ["add new vendor", "change-records"],
  [
    "customer order is stuck because not enough stock. how do i know which of my items is holding it up and what happens next",
    "stock-check",
    "ask-revised-po",
  ],
  ["how to change the selling price for one customer", "change-records"],
  ["save my filtres so i dont set them every morning", "saved-views"],
  ["where do i approve", "decide-spr"],
  ["the Approve button is grey", "decide-spr"],
  ["can i reject a requisition and send it back with a comment", "decide-spr"],
  [
    "i'm on leave next week, how do i pass my approvals to someone else",
    "decide-spr",
  ],
  ["do all three of us need to approve or just one", "decide-spr"],
  ["which orders are late", "late-orders"],
  [
    "why is this order not moving, its been sitting there for days and i dont know who is supposed to do something",
    "order-progress",
    "late-orders",
    "team-tasks",
  ],
  [
    "what does average time to decide SPR on the dashbord mean",
    "words",
    "kpis",
  ],
  ["can i approve from my phone", "phone-tablet"],
  ["stop the bell notifying me for everything", "availability"],
  ["undo approval, clicked wrong one", "undo"],
  ["see who changed the quantity on an order and when", "audit-log"],
  ["can you approve all the pending ones for me", "ask-spark"],
  ["how do i mark an order as packed on the tablet", "pack-order"],
  [
    "the pack button is greyed out, goods are right here waiting",
    "confirm-payment",
    "pack-order",
  ],
  ["where do i see what i need to pack today", "my-tasks"],
  [
    "carton count doesnt match the packing list, what do i do",
    "count-cartons",
    "checks",
  ],
  ["can i print the packing list from my tablet", "make-papers", "pack-order"],
  ["screen is too bright in the store room, how to make it dark", "theme"],
  [
    "why is this order still on hold, can i release it or not",
    "order-progress",
  ],
  ["print shipping labels for the boxes", "make-papers"],
  [
    "wat are the steps left before this one can go to the forwarder",
    "order-progress",
    "order-panel",
  ],
  ["how do i confirm customer has paid", "confirm-payment"],
  [
    "bank account number is all stars, how to see the full one",
    "hidden-values",
  ],
  ["export overdue orders excel", "export-list"],
  [
    "which customers are on credit terms and when is their money due",
    "customer-credit",
  ],
  ["can the app send the money to the vendor for me", "pay-vendor"],
  [
    "vendors PI shows different bank details from last time, now payment is stuck. how do i clear it?",
    "payee",
  ],
  ["how to do a credit note", "make-papers"],
  ["who changed the price on this order and when", "audit-log"],
  ["ask spark to mark the invoice as paid", "ask-spark"],
  ["invoic amount and PO dont tally, where is the difference shown", "checks"],
  ["wheres the AWB number for this shipment", "order-documents"],
  [
    "I uploaded the bill of lading but it didnt read any of the fields, only the type. is something broken or do i have to key everything in myself?",
    "confirm-type",
  ],
  ["can i get reminded if shipping docs are late", "reminders"],
  ["upload failed, file is a photo of the AWB from my phone", "file-types"],
  [
    "save my filter so i dont have to set up the shipment list every morning",
    "saved-views",
  ],
  ["im on leave next week, how do i set myself as away", "availability"],
  ["how do i add a new staff member", "add-user"],
  ["change someone from warehouse to finance, where", "add-user"],
  ["what can a support person actually do compared to me", "my-access"],
  ["a colleague left last week, how do I stop them signing in", "disable-user"],
  [
    "can i make my own role with just some of the permisions",
    "change-permissions",
  ],
  ["how much have we spent on AI this month", "ai-cost"],
  [
    "is there a daily limit on the ai and what happens when we hit it",
    "ai-limit",
  ],
  [
    "wich AI are we using, is it a real one or the pretend one",
    "spark-sources",
    "test-ai",
  ],
  ["busness central connection is it working?", "connections"],
  ["remove a colleagues profile photo, its not appropriate", "review-pictures"],
  ["reset password for someone who is locked out", "change-details"],
  ["who changed the quantity on this order", "audit-log"],
  ["export audit log excel", "export-list", "audit-log"],
  [
    "how can i tell nobody has edited or deleted entries in the history",
    "audit-chain",
    "audit-log",
  ],
  ["show me everything one person did yesterday", "audit-log"],
  ["refused attempts", "refusals", "audit-log"],
  [
    "why cant I see the bank account number, it's just dots and I'm checking it for audit",
    "hidden-values",
  ],
  [
    "did any of our documents get sent to an outside AI company? need proof of what left",
    "ai-data",
  ],
  [
    "Can someone approve their own request? I need to show the reviewers that it is blocked and where that gets recorded when somebody tries it.",
    "refusals",
    "decide-spr",
  ],
  [
    "how long are audit records kept, and can I set it to delete after a few years",
    "audit-log",
  ],
  [
    "trace id from an error message, where do I look it up",
    "error-help",
    "audit-log",
  ],
  ["wheres the list of orders that are running late", "late-orders"],
  ["why is there no Approve button for me", "decide-spr", "my-access"],
  [
    "I only need to look at things. Is there anything I can accidentally change by clicking around?",
    "my-access",
    "demo-reset",
  ],
  ["where is this order stuck and who has it", "order-progress"],
  ["how to save my filter so i dont redo it every morning", "saved-views"],
  ["make the screen dark, too brigth", "theme"],
  ["how to change my password", "change-details"],
  [
    "I forget my password and cannot login, who can send me new one?",
    "change-details",
  ],
  ["where i put my photo, now it only show two letters", "picture"],
  [
    "picture upload say file not accepted, what kind of picture it want",
    "picture",
  ],
  ["how do i turn on the 6 digit code from phone when sign in", "two-step-on"],
  [
    "I changed my phone and the authenticator codes are gone. How can I get back into my account?",
    "lost-phone",
  ],
  [
    "who can see what i upload and what i ask here, is my boss able to read my chats?",
    "find-upload",
    "spark-conversations",
  ],
  ["screen too white hurt my eyes, how make it black", "theme"],
  ["can the app talk my language, chinese or tamil?", "language"],
  ["the left side menu take too much space, can i hide it", "side-menu"],
  [
    "why my collegue see Audit log in the menu but i dont have it",
    "my-access",
    "audit-log",
  ],
  ["how to show only the orders that are late", "late-orders"],
  [
    "can i choose which colums to see in the customer list, i dont need all of them",
    "choose-columns",
  ],
  [
    "I filter the list same way every morning, can it remember so I no need do again?",
    "saved-views",
  ],
  [
    "is there keybord shortcut to search, i dont want use mouse",
    "shortcuts",
    "find-record",
  ],
  [
    "can i open two orders in two tab same time, will it mix up",
    "open-records",
  ],
  [
    "I pressed confirm on a field but the number was wrong, can I undo it?",
    "check-fields",
    "reopen-document",
  ],
  ["how delete a file i uploaded by mistake", "delete-upload"],
  [
    "it says something went wrong and show a long code, what i do with this code",
    "error-help",
  ],
  ["the Approve button is grey and I cannot click it, why?", "decide-spr"],
  ["upload say i reach the limit, when can i upload again", "upload-limit"],
  [
    "are these customers real? can i try things without breaking anything",
    "demo-reset",
  ],
  ["how to swich to other role in the demo", "switch-role"],
  ["can you approve this order for me, I am very busy today", "ask-spark"],
  [
    "where does your answer come from, are you a real AI or some fixed text?",
    "spark-sources",
  ],
  [
    "can you send email to the customer to say the shipment will be late",
    "message-customer",
  ],
  [
    "I want to get a notificaton on my phone or whatsapp when a task is waiting for me",
    "reminders",
  ],
  [
    "a PO came in by email this morning, where do i put it so the system can read it",
    "upload-document",
  ],
  [
    "the thing says its not very sure about some of the fields, what am i supposed to do with those",
    "check-fields",
  ],
  [
    "it thinks my file is a packing list but its actually an invoice. how to change",
    "confirm-type",
  ],
  ["can i upload a photo of a paper form taken with my phone", "file-types"],
  ["I uploaded the wrong file by mistake, can i delte it", "delete-upload"],
  [
    "how do I key in an order by hand if the customer only rang us",
    "enter-order",
  ],
  [
    "customer wants to change the qty after i already saved the order, where do i edit",
    "change-order",
    "revise-po",
  ],
  ["how to cancel an order draft i made wrongly", "void-order"],
  [
    "who changed this order yesterday? i need to see what it looked like before",
    "audit-log",
    "po-versions",
  ],
  ["what does SPR mean and do i need to raise one", "words", "raise-spr"],
  [
    "Im new and I don't know what I'm supposed to do today, where is my to-do stuff",
    "my-tasks",
  ],
  [
    "order stuck at one step for days, how do i know whose turn it is now",
    "order-progress",
    "team-tasks",
  ],
  [
    "why is there a red flag / exception on this order and how do i clear it",
    "checks",
  ],
  [
    "customer says they paid already. who confirms it and can the warehouse pack now?",
    "confirm-payment",
  ],
  ["what is PI", "words"],
  ["why cant i see the bank account numbers, its just dots", "hidden-values"],
  ["search order by customer PO number", "find-record", "order-progress"],
  ["how do i get this list into excel to send my supervisor", "export-list"],
  [
    "my table is missing the price column, i think i hid it by accident",
    "choose-columns",
  ],
  [
    "is there a way to save my filters so i dont have to pick them every morning",
    "saved-views",
  ],
  ["can Spark approve this for me? im in a hurry", "ask-spark"],
  ["can i talk to you with my mic instead of typing", "dictate"],
  [
    "where do your answers come from, can i trust them or must i double check",
    "spark-sources",
    "ask-spark",
  ],
  ["how to set up the 6 digit code thing when logging in", "two-step-on"],
  ["im going on leave next week how do i show im away", "availability"],
  ["screen is too bright, dark mod pls", "theme"],
  ["keyboard shortcuts", "shortcuts"],
  [
    "I'm supposed to check who signed off on something last week but I don't see any Audit log in my menu, is it hidden or am I not allowed to see it?",
    "audit-log",
    "my-access",
  ],
  ["can you email the customer the tracking number for me", "message-customer"],
  [
    "can the customer log in themself to check where their order is",
    "customer-access",
  ],
  [
    "can i pay the vendor straight from here, like do the bank transfer",
    "pay-vendor",
  ],
  ["how to change the app to chinese language", "language"],
  ["how do i upload a PO the customer emailed me", "upload-document"],
  ["scanned copy wont read, just sits there", "file-types", "read-again"],
  ["ai read the qty wrong, how to fix before confirm", "check-fields"],
  ["what does the percentage next to each field mean", "check-fields"],
  ["it thinks my packing list is an invoice. chnage it", "confirm-type"],
  ["uploaded the wrong file by mistake, delete it", "delete-upload"],
  ["type order by hand, no PO file", "enter-order"],
  [
    "customer changed the quantity after i saved, where do i edit",
    "change-order",
    "revise-po",
  ],
  [
    "see what the order looked like before someone edited it",
    "po-versions",
    "audit-log",
  ],
  ["cancel order", "cancel-order", "void-order"],
  [
    "not enough stock for this PO, what do i do now",
    "ask-revised-po",
    "stock-check",
  ],
  ["whats waiting on me today", "my-tasks"],
  ["why cant i approve this SPR, button not there", "decide-spr"],
  [
    "who is holding this order and for how long",
    "order-progress",
    "team-tasks",
  ],
  ["how to make the PI with bank details", "pi-sent"],
  ["customer says they paid, where do i mark it", "confirm-payment"],
  ["why are the prices showing as hidden for me", "hidden-values"],
  ["mismatch on PO vs packing list, how do i clear the exeption", "checks"],
  [
    "cant find an order, only got the customers PO number",
    "find-record",
    "order-progress",
  ],
  ["save my filters so i dont redo them every morning", "saved-views"],
  ["export the order list to excel", "export-list"],
  ["can spark just approve it for me", "ask-spark"],
  ["can i talk to spark instead of typing", "dictate"],
  ["spark answer says Mock AI, is that real or not", "spark-sources"],
  ["turn on 2 step login", "two-step-on"],
  ["set myself as away", "availability"],
  ["screen too bright at night", "theme"],
  ["keyboard shortcut to jump to search?", "shortcuts"],
  ["who changed this order and when, audit", "audit-log"],
  ["add a new user and give them the warehouse role", "add-user"],
  [
    "send the shipping email straight to the customer from here",
    "message-customer",
  ],
  ["can the customer log in and track their own order", "customer-access"],
  ["pay the vendor by bank transfer from the app now", "pay-vendor"],
  [
    "how do i put in a purchase order the customer emailed me",
    "upload-document",
  ],
  [
    "what kind of files can i upload? i only have a photo of the PO",
    "file-types",
  ],
  [
    "the ai got a quantity wrong when it read my pdf, can i fix it",
    "check-fields",
  ],
  [
    "why does it say requires approval next to some of the fields",
    "check-fields",
  ],
  ["uploaded the wrong file by mistake, how to delte it", "delete-upload"],
  ["no PDF with me, can I just type the order in myself", "enter-order"],
  [
    "customer changed their mind and wants fewer pieces, where do i edit the order",
    "change-order",
    "revise-po",
  ],
  [
    "is there a way to see who changed this order and what it looked like before",
    "po-versions",
    "audit-log",
  ],
  ["what am i supposed to do now? where is my to do list", "my-tasks"],
  [
    "this order seems stuck, how do i know whose turn it is",
    "order-progress",
    "team-tasks",
  ],
  [
    "not enough stock for what they ordered, what happens",
    "stock-check",
    "ask-revised-po",
  ],
  [
    "customer says they have paid already, where do i mark it so the warehouse can start packing",
    "confirm-payment",
  ],
  ["how to make the proforma invoice with our bank details", "pi-sent"],
  ["why are the bank numbers and prices all hidden with dots", "hidden-values"],
  ["can I pay the supplier straight from here by bank transfer", "pay-vendor"],
  [
    "will it email the invoice to the customer for me automaticaly",
    "message-customer",
    "make-papers",
  ],
  [
    "packing list doesnt match the PO, where can i see whats different",
    "checks",
  ],
  [
    "how do i find all orders from one customer that are late and download them into excel",
    "late-orders",
    "export-list",
  ],
  [
    "can i hide some columns and keep it like that for next time",
    "choose-columns",
  ],
  ["can Spark approve the request for me if i tell it to", "ask-spark"],
  ["can i talk to the assistant instead of typing", "dictate"],
  [
    "is the answer from Spark a real AI or something made up for the demo",
    "spark-sources",
  ],
  [
    "if i type real customer info into this demo where does it go and who can see it, will it be deleted after i leave?",
    "demo-reset",
    "upload-document",
  ],
  ["how to turn on the 6 digit code when logging in", "two-step-on"],
  ["how do i see the screens a warehouse person sees", "switch-role"],
  ["screen too bright", "theme"],
  ["keybord shortcuts", "shortcuts"],
  [
    "i'm the admin, how do i add a new staff member and choose what they are allowed to do",
    "add-user",
    "change-permissions",
  ],
  [
    "is there a record of everything people did that an auditor could check, and can anyone erase it",
    "audit-log",
    "audit-chain",
  ],
  ["is there a mobile app i can download from the app store", "phone-tablet"],
];

/** What the guide has no page for, and must not pretend to. */
const NOT_COVERED: readonly string[] = [
  "can i reserve stock for a customer while waiting for them to reply",
  "how do i apply for annual leave in here",
  "where can i track the courier live on a map for the customers shipment",
  "where can i see how much we sold of an item over the past 3 months",
  "can the system predict next month demand and auto reorder for me",
  "download the KPI charts as pdf for management meeting",
  "book annual leave",
  "whats our profit margin this quarter by brand",
  "scan carton barcode with tablet camera",
  "recieved less than the invoice says, where to flag it",
  "can I approve my own payment clearance if the other approver is away today",
  "live tracking of the flight or vessel",
  "import permit still not in, how to chase it",
  "how do i add a new forwarder",
  "book courier pickup from here",
  "can we link our company single sign on so people use their work email login",
  "email me an alert whenever someone views prices after hours",
  "print the KPI page for a meeting",
  "schedule a weekly sales report to my inbox",
  "whats the exchange rate to SGD for today",
  "can i log in with my fingerprint or face instead of typing",
  "how to apply annual leave",
  "can i chat with my teammate inside here or tag them on an order",
  "how do i apply for annual leave and see how many days i have left",
  "the office printer is jammed and keeps blinking, how do i fix it",
  "apply for annual leave",
  "does this track the courier's truck live on a map",
  "can i apply for annual leave here",
  "can it connect to our own accounting software, we don't use Business Central",
];

const pageOf = (question: string): string | undefined => {
  const best = searchHelp(question)[0];
  return best !== undefined && best.score >= HELP_ANSWERS
    ? best.topic.id
    : undefined;
};

describe("the help guide on questions as people type them", () => {
  it("answers at least 95 in 100 of them with the right page", () => {
    const missed = COVERED.filter(
      ([question, ...pages]) => !pages.some((id) => id === pageOf(question)),
    ).map(([question]) => question);
    expect(missed.length, missed.join("\n")).toBeLessThanOrEqual(
      COVERED.length * 0.05,
    );
  });

  it("answers at most 1 in 100 of them with a wrong page", () => {
    const wrong = COVERED.filter(([question, ...pages]) => {
      const answer = pageOf(question);
      return answer !== undefined && !pages.some((id) => id === answer);
    }).map(([question]) => `${question} -> ${pageOf(question) ?? ""}`);
    expect(wrong.length, wrong.join("\n")).toBeLessThanOrEqual(
      COVERED.length * 0.01,
    );
  });

  it("has the right page among the first three for 99 in 100 of them", () => {
    const far = COVERED.filter(
      ([question, ...pages]) =>
        !searchHelp(question)
          .slice(0, 3)
          .some(({ topic }) => pages.some((id) => id === topic.id)),
    ).map(([question]) => question);
    expect(far.length, far.join("\n")).toBeLessThanOrEqual(
      COVERED.length * 0.01,
    );
  });

  it("stays silent on nine in ten of those that it does not cover", () => {
    const answered = NOT_COVERED.filter(
      (question) => pageOf(question) !== undefined,
    );
    expect(answered.length, answered.join("\n")).toBeLessThanOrEqual(
      NOT_COVERED.length * 0.1,
    );
  });

  it("names only pages that the guide has", () => {
    const ids = COVERED.flatMap(([, ...pages]) => pages);
    expect(ids.filter((id) => helpTopic(id) === undefined)).toEqual([]);
  });
});
