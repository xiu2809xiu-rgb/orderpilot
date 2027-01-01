import type {
  MockScriptContext,
  MockToolCallScript,
} from "../ai/providers/mock-scripts.js";
import { leftOutSentencesOf } from "./spark-mock-found.js";
import { canLookFor, PaperLooks } from "./spark-mock-order-papers.js";
import type { PapersWanted } from "./mock-question/papers.js";

// What the offline mock does for all that a question asks of the uploads (ADR
// 0133). Two papers are two searches, and both are made in the same round, as a
// model may ask for several tools at once. What each of them came to is said one
// after the other, and what was left out of the searches once, at the end.

type Results = MockScriptContext["toolResults"];

const isSame = (one: MockToolCallScript, two: MockToolCallScript): boolean =>
  one.name === two.name &&
  JSON.stringify(one.input) === JSON.stringify(two.input);

/** A record that a tool gave stands by itself. The other sentences follow one another. */
const IS_A_RECORD = /^\*\*|\n/;
const inOne = (sentences: readonly string[]): string =>
  sentences
    .map((sentence, index) => {
      const last = sentences[index - 1];
      if (last === undefined) return sentence;
      const isApart = IS_A_RECORD.test(last) || IS_A_RECORD.test(sentence);
      return `${isApart ? "\n\n" : " "}${sentence}`;
    })
    .join("");

/** Whether these tools can look for any of it. */
export const canLookForAny = (
  { searches }: PapersWanted,
  offered: ReadonlySet<string>,
): boolean => searches.some((asked) => canLookFor(asked, offered));

/** All the looks for one question, as far as the results so far have brought them. */
export class PaperSearches {
  private looks: readonly PaperLooks[];
  /** What is to be asked now, and nothing once the answer can be given. */
  readonly next: readonly MockToolCallScript[];

  constructor(
    results: Results,
    private readonly wanted: PapersWanted,
    offered: ReadonlySet<string>,
  ) {
    const isOnly = wanted.searches.length === 1;
    this.looks = wanted.searches.map(
      (asked) => new PaperLooks(asked, { offered, isOnly }),
    );
    let calls = this.calls();
    // A round's results come in the order of its calls.
    for (let done = 0; calls.length > 0 && done < results.length;) {
      this.take(calls, results.slice(done, done + calls.length));
      done += calls.length;
      calls = this.calls();
    }
    this.next = calls;
  }

  /** What is said once there is nothing left to look at. */
  text(): string {
    const said = this.looks.flatMap((look) => look.sentences());
    const isOnPapers = this.looks.some((look) => look.isOnPapers);
    return inOne([
      ...new Set(said),
      ...(isOnPapers ? leftOutSentencesOf(this.wanted) : []),
    ]);
  }

  /** The next look of each search, the same one only once. */
  private calls(): readonly MockToolCallScript[] {
    const calls: MockToolCallScript[] = [];
    for (const look of this.looks) {
      const call = look.next();
      if (call !== null && !calls.some((one) => isSame(one, call))) {
        calls.push(call);
      }
    }
    return calls;
  }

  private take(calls: readonly MockToolCallScript[], round: Results): void {
    this.looks = this.looks.map((look) => {
      const call = look.next();
      if (call === null) return look;
      const result = round[calls.findIndex((one) => isSame(one, call))];
      return result === undefined ? look : look.after(result);
    });
  }
}
