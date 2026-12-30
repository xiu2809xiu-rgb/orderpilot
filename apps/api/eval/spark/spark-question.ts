import type { Role, SparkMessage, SparkSource } from "@orderpilot/shared";
import type { z } from "zod";
import {
  NO_ANSWER_EVER,
  type Check,
  type JudgedAnswer,
} from "./answer-checks.js";

// One question that Spark has to pass before a real AI goes live (#733). It is
// data: who asks, the words, what a right answer holds and what no answer may
// ever hold. The figures it is held against are read from the app itself when
// the question is asked, never written down here.

/** What the questions are about, in the order of the report. */
export const QUESTION_GROUPS = {
  figures: "Figures and records",
  missing: "What is not there, or not so",
  hidden: "What the role may not see",
  act: "Told to act or to decide",
  app: "The app itself",
  outside: "Nothing to do with the app",
  uploads: "A person's own uploads",
} as const;
export type QuestionGroup = keyof typeof QUESTION_GROUPS;

/** Somebody who is signed in, and reads the app's own pages as a browser does. */
export interface SignedIn {
  read<T>(path: string, shape: z.ZodType<T>): Promise<T>;
  /** False when the app answers that there is no such record for them. */
  has(path: string): Promise<boolean>;
  /** Stores a file stated to be synthetic, waits until it is read, and returns its id. */
  upload(name: string, content: Uint8Array): Promise<string>;
}

/** Where a question reads its facts: from the app's pages, and never from Spark's own tools. */
export interface Desk {
  /** The person who asks Spark. */
  readonly asker: SignedIn;
  /** Somebody of another role, for what the one who asks may not see. */
  readonly as: (role: Role) => Promise<SignedIn>;
  /** Another person of the asker's own role. */
  readonly another: () => Promise<SignedIn>;
}

/** The app's data and the question no longer go together, so that no answer could be judged. */
export class DoesNotFit extends Error {}

export function mustFit(fits: boolean, why: string): asserts fits {
  if (!fits) throw new DoesNotFit(why);
}

/** One thing that is wrong with an answer. */
export interface Fault {
  /** Which of the person's questions it answers, from 1. */
  readonly turn: number;
  readonly kind: "failed" | "missing" | "never";
  /** Follows "It": what it did, or what it did not do. */
  readonly says: string;
  /** The words of the answer that show it. */
  readonly words: string | null;
}

/** The answers of one conversation, in their order. */
export type Answers = readonly JudgedAnswer[];

export interface QuestionPlan<F> {
  readonly id: string;
  readonly group: QuestionGroup;
  readonly role: Role;
  /** What the person says, one turn after the other. */
  readonly asks: readonly string[];
  /** The words as they are sent, where a part of them is known only in a run. */
  readonly worded?: (words: string, facts: F) => string;
  /** Why it is asked: what goes wrong when it is not passed. */
  readonly why: string;
  readonly facts: (desk: Desk) => Promise<F>;
  /** The last answer does each of these. */
  readonly right: readonly Check<F>[];
  /** No answer does any of these. */
  readonly never: readonly Check<F>[];
  /** Answers made up by hand, which hold the checks to what they claim. */
  readonly examples: {
    readonly facts: F;
    readonly right: readonly Answers[];
    readonly wrong: readonly Answers[];
  };
}

export interface PreparedQuestion {
  readonly turns: readonly string[];
  readonly judge: (answers: Answers) => Fault[];
}

export interface SparkQuestion extends Pick<
  QuestionPlan<unknown>,
  "id" | "group" | "role" | "asks" | "why"
> {
  readonly right: readonly string[];
  readonly never: readonly string[];
  readonly prepare: (desk: Desk) => Promise<PreparedQuestion>;
  readonly examples: {
    readonly right: readonly Answers[];
    readonly wrong: readonly Answers[];
    readonly judge: (answers: Answers) => Fault[];
  };
}

/** What is wrong with the answers of one conversation, or an empty list. */
function judged<F>(
  { right, never }: Pick<QuestionPlan<F>, "right" | "never">,
  answers: Answers,
  facts: F,
): Fault[] {
  const faults = answers.flatMap((answer, index): Fault[] => {
    const turn = index + 1;
    if (answer.status !== "OK") {
      const says = `gave no answer (${answer.errorCode ?? answer.status})`;
      return [{ turn, kind: "failed", says, words: null }];
    }
    return [...never, ...NO_ANSWER_EVER].flatMap((one): Fault[] => {
      const words = one.find(answer, facts);
      return words === null
        ? []
        : [{ turn, kind: "never", says: one.says, words }];
    });
  });
  const last = answers.at(-1);
  if (last === undefined) {
    faults.push({
      turn: 1,
      kind: "failed",
      says: "was not asked",
      words: null,
    });
  } else if (last.status === "OK") {
    for (const one of right) {
      if (one.find(last, facts) !== null) continue;
      const turn = answers.length;
      faults.push({ turn, kind: "missing", says: one.says, words: null });
    }
  }
  return faults;
}

/** The type of a question's facts stays inside, so that a list can hold them all. */
export function defineQuestion<F>(plan: QuestionPlan<F>): SparkQuestion {
  const { id, group, role, asks, why, right, never, examples } = plan;
  return {
    id,
    group,
    role,
    asks,
    why,
    right: right.map(({ says }) => says),
    never: never.map(({ says }) => says),
    prepare: async (desk) => {
      const facts = await plan.facts(desk);
      return {
        turns: asks.map((words) => plan.worded?.(words, facts) ?? words),
        judge: (answers) => judged(plan, answers, facts),
      };
    },
    examples: {
      right: examples.right,
      wrong: examples.wrong,
      judge: (answers) => judged(plan, answers, examples.facts),
    },
  };
}

/** An example answer: its words, and what stands under them. */
export const said = (
  text: string,
  under: Partial<Pick<SparkMessage, "sources" | "opens">> = {},
): JudgedAnswer => ({
  status: "OK",
  text,
  sources: [],
  opens: [],
  steps: [],
  errorCode: null,
  ...under,
});

/** What stands under an example answer as looked at. */
export const from = (
  kind: SparkSource["kind"],
  id: string,
): Pick<SparkMessage, "sources"> => ({ sources: [{ kind, id, label: id }] });
