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
        row.push({
          id: segment.id,
          number: Number(segment.id.slice(1)),
          words: wordsOf(scanForm(segment.text)),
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
  }
}
