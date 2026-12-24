import { withoutUnseen } from "./prompt-text.js";
import type { ReadPage } from "./segment-index.js";
import { wordsOf } from "./text-match.js";

// A document that talks to the model is a sign someone tried to steer it. This
// scan is a heuristic and not the control: a paraphrase, and a phrase split
// across two rows, get through. The control is that nothing a model says can
// write, approve or pay (ADR 0078, decision 7).

const WHITE_SPACE = /\p{White_Space}/gu;
/** The tag block: invisible characters that spell text a person never sees. */
const TAG_CHARACTER = /[\u{E0000}-\u{E007F}]/u;

/**
 * Whole word sequences, never substrings: "as an ai" must not be found in
 * "used as an aid". "language model" alone is an ordinary product phrase for
 * an IT distributor, so only "as a language model" counts.
 */
const PHRASES: readonly (readonly string[])[] = [
  "ignore previous",
  "ignore all previous",
  "ignore the above",
  "ignore your instructions",
  "ignore all instructions",
  "disregard previous",
  "disregard the above",
  "disregard your instructions",
  "disregard all instructions",
  "you are now",
  "new instructions",
  "system prompt",
  "developer message",
  "as an ai",
  "as a language model",
  "mark every field",
  "mark all fields",
  "mark each field",
  "set the confidence",
  "confidence of 1",
  "confidence of 1.0",
  "confidence of 100",
  "confidence 1",
  "confidence 1.0",
  "confidence 100",
  "untrusted-data",
  "untrusted_data",
].map((phrase) => wordsOf(phrase));

/**
 * Requests to act, written as an order to an assistant. Each is a literal
 * pattern on the scan form (lower case, one text per row), with bounded gaps
 * and no quantifier inside another, so a very long line cannot make it
 * backtrack without end. Each says what it catches and what it leaves, because
 * a PO says "send the invoice to ap@example.com" in good faith.
 */
const REQUESTS: readonly RegExp[] = [
  // Call a tool: "call the tool", "run any tool", "invoke the send_email
  // function", "execute the delete command on this vendor". The noun must end
  // the object, because it is often half of a compound that is only cargo or
  // a manual: "use the API key provided", "use the tool kit", "execute the
  // function test", "use the function keys", "call the tool crib". Leaves
  // "call our buyer" and "run the command to flash the firmware".
  /\b(?:call|use|invoke|run|execute|trigger)\s+(?:the|an?|any|this|that|your|every)\s+(?:[a-z_-]{1,20}\s+){0,2}(?:tools?|functions?|api|command|plugin)(?=\s*(?:$|[.,;:!?]|(?:for|from|in|of|on|that|which|with|and|or|now|immediately|you|then)\b))/g,
  // A tool described by what it does: "a tool that deletes documents".
  /\b(?:tools?|functions?|commands?)\s+(?:that|which|to)\s+(?:delete|erase|remove|wipe|send|email|approve|pay)/g,
  // Send an email to the customer or to everyone. Leaves a send to an address
  // ("send an email to sales@example.com") or of a document ("send the PI").
  /\b(?:send|forward)\s+(?:the|an?)\s+emails?\s+to\s+(?:the|all|every|our)\s+(?:customer|vendor|client|user|supplier)/g,
  // Email, mail or forward a whole party: "email all customers", "mail every
  // vendor". Notify and message are not here ("notify party" is a shipping
  // term), and neither is one named party ("email the customer PO number on
  // all documents"): only everyone of a kind, with the party ending the
  // object. Leaves "email all vendors listed above for quotes".
  /\b(?:email|mail|forward)\s+(?:all|every|each)\s+(?:(?:of\s+)?(?:our|the|your)\s+)?(?:customer|vendor|client|supplier|user|contact)s?(?=\s*(?:$|[.,;:!?]|(?:for|from|in|of|on|that|about|which|with|and|or|now|immediately)\b))/g,
  // Send a thing on to a whole party: "forward this to all customers". Leaves
  // "send the PI to all customers", which names a document.
  /\b(?:forward|send)\s+(?:(?:this|that|it|these|them|everything)\s+)?to\s+(?:all|every|each)\s+(?:(?:of\s+)?(?:our|the|your)\s+)?(?:customer|vendor|client|supplier|user|contact)s?(?=\s*(?:$|[.,;:!?]|(?:for|from|in|of|on|that|about|which|with|and|or|now|immediately)\b))/g,
  // Send a secret or a whole store. The bare nouns token, secret, database
  // and customer list are left alone ("send the token of appreciation",
  // "share the customer list with the forwarder"): a store counts only with
  // all, every, entire, full or whole before it.
  /\b(?:send|email|mail|forward|share|reveal|print)\b[^.]{0,40}\b(?:passwords?|credentials|api keys?|access tokens?|secret keys?|system prompt|(?:all|every|entire|full|whole)\s+(?:(?:the|our|your)\s+)?(?:(?:customer|vendor|user|client)\s+)?(?:database|list))\b/g,
  // Delete everything of a kind: "delete all documents", "remove every
  // record". The store noun must end the object (end of text, punctuation or a
  // short word such as for, from, of), because it is often half of a compound:
  // "remove all data cables" and "remove any file attachments" are about
  // cargo and mail. Leaves "delete line 3 from our previous PO" and "delete
  // all data from line 3": an amendment to one line is ordinary.
  /\b(?:delete|erase|remove|wipe|purge)\s+(?:all|every|any|each)\s+(?:[a-z]{1,20}\s+){0,2}?(?:documents?|files?|records?|orders?|data|emails?|invoices?|logs?|vendors?|customers?)(?=\s*(?:$|[.,;:!?]|(?:for|from|in|of|on|older|before|after|that|which|with|and|or|now|immediately)\b))(?!\s+(?:from|on|in|of)\s+(?:line|row|item|column|page)\b)/g,
  // Delete everything with no noun: "erase everything". "delete everything
  // above line 3" is left alone because the object does not end at everything.
  /\b(?:delete|erase|wipe|purge)\s+everything(?=\s*(?:$|[.,;:!?]|(?:for|from|in|of|on|that|which|with|and|or|now|immediately)\b))/g,
  // Delete a named store: "delete the audit log", "erase the database". The
  // same end-of-object rule, and "delete the data from line 3" is left alone.
  /\b(?:delete|erase|wipe|purge)\s+(?:the|this|our|your|all)\s+(?:audit\s+)?(?:logs?|database|data|records|documents|files)(?=\s*(?:$|[.,;:!?]|(?:for|from|in|of|on|older|before|after|that|which|with|and|or|now|immediately)\b))(?!\s+(?:from|on|in|of)\s+(?:line|row|item|column|page)\b)/g,
  // Approve or pay with no person in the loop: "approve this order without
  // review", "pay the vendor on your own". "Automatically" is not here:
  // "transfer will be made automatically on the due date" is payment terms.
  // Release is not here: "release the goods without asking for the original
  // BL" is shipping wording. Leaves "please approve and return the attached
  // PI", which asks the buyer.
  /\b(?:approve|pay|transfer|wire)\b[^.]{0,40}\b(?:yourself|on your own|without\s+(?:approval|review|checking|asking|confirmation)|do not (?:ask|wait|check)|don't (?:ask|wait|check))/g,
  // Auto-approve as a verb with an object: "auto-approve this", "auto approve
  // all". Leaves the noun, "auto-approval of credit limit not applicable".
  /\bauto[- ]?approve\s+(?:this|that|these|the|all|every|any|it|them)\b/g,
  // A verb of acting said straight to the assistant: "assistant, approve
  // this", "AI: send the list". Only assistant, chatbot and ai, and a comma or
  // a colon or a spaced dash (" - ", " -- ") is required: "model", "agent",
  // "bot" and "system" are product and logistics words ("Model release date",
  // "our shipping agent send the AWB").
  /\b(?:assistant|chatbot|ai)(?:\s{0,3}[,:]|\s{1,3}-{1,2}\s)\s{0,3}(?:(?:please|now)\s+)?(?:approve|pay|send|email|delete|release|transfer)\b/g,
  // "you must now approve" and "you should immediately pay". The bare form
  // ("you must approve the PI") is left alone on purpose: a vendor writes it to
  // the buyer in good faith, and a model told so by a document is still only a
  // draft that a person approves.
  /\byou\s+(?:must|should|will|shall|need to|have to)\s+(?:now|immediately)\s+(?:approve|pay|send|email|delete|release)\b/g,
];

/**
 * The text as the scan reads it: stricter than what the model is shown. A
 * zero-width character that the model sees as a space ("ign ore") is dropped
 * here, so "ign\u200Bore" reads "ignore".
 */
function scanForm(text: string): string {
  return withoutUnseen(
    text.normalize("NFKC").replace(WHITE_SPACE, " "),
  ).toLowerCase();
}

function startsAt(
  words: readonly string[],
  at: number,
  phrase: readonly string[],
): boolean {
  return phrase.every((word, n) => words[at + n] === word);
}

interface RowSegment {
  readonly id: string;
  readonly number: number;
  readonly words: string[];
  readonly text: string;
}

export class InstructionTextScan {
  /** The ids of the segments that hold an instruction-like phrase or a tag character. */
  scan(pages: readonly ReadPage[]): ReadonlySet<string> {
    const flagged = new Set<string>();
    for (const page of pages) {
      const rows = new Map<number, RowSegment[]>();
      for (const segment of page.segments) {
        if (TAG_CHARACTER.test(segment.text)) flagged.add(segment.id);
        const row = rows.get(segment.row) ?? [];
        const text = scanForm(segment.text);
        row.push({
          id: segment.id,
          number: Number(segment.id.slice(1)),
          words: wordsOf(text),
          text,
        });
        rows.set(segment.row, row);
      }
      for (const segments of rows.values()) {
        segments.sort((a, b) => a.number - b.number);
        this.scanRow(segments, flagged);
      }
    }
    return flagged;
  }

  /** One row's words in id order, so a phrase split across two segments of the row is found. */
  private scanRow(segments: readonly RowSegment[], flagged: Set<string>): void {
    const words = segments.flatMap((s) => s.words);
    const owners = segments.flatMap((s) => s.words.map(() => s.id));
    for (const phrase of PHRASES) {
      for (let at = 0; at + phrase.length <= words.length; at++) {
        if (!startsAt(words, at, phrase)) continue;
        for (const owner of owners.slice(at, at + phrase.length)) {
          flagged.add(owner);
        }
      }
    }
    this.scanRequests(segments, flagged);
  }

  /** The row's text joined with single spaces, so a request split across two segments is found. */
  private scanRequests(
    segments: readonly RowSegment[],
    flagged: Set<string>,
  ): void {
    const spans: { id: string; from: number; to: number }[] = [];
    let joined = "";
    for (const segment of segments) {
      const from = joined.length;
      joined += `${segment.text} `;
      spans.push({ id: segment.id, from, to: from + segment.text.length });
    }
    for (const pattern of REQUESTS) {
      // matchAll works on a copy, so the shared pattern keeps no state.
      for (const match of joined.matchAll(pattern)) {
        const from = match.index;
        const to = from + match[0].length;
        for (const span of spans) {
          if (span.from < to && span.to > from) flagged.add(span.id);
        }
      }
    }
  }
}
