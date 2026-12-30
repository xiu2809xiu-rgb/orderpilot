import type { JudgedAnswer } from "./answer-checks.js";
import { AppRefused, type SparkApp } from "./spark-app.js";
import {
  DoesNotFit,
  type Fault,
  type SparkQuestion,
} from "./spark-question.js";

// Asks the questions one after the other, each as its own person and in a
// conversation of its own, and judges what came back.

export interface AskedQuestion {
  readonly question: SparkQuestion;
  /** The words as they were sent. */
  readonly said: readonly string[];
  readonly answers: readonly JudgedAnswer[];
  readonly faults: readonly Fault[];
  /** Why it could not be asked, or null. */
  readonly unasked: string | null;
}

export const passed = ({ faults, unasked }: AskedQuestion): boolean =>
  unasked === null && faults.length === 0;

export interface QuestionRun {
  readonly asked: readonly AskedQuestion[];
  /** Why the run ended before the last question, or null. */
  readonly stopped: string | null;
}

/** With these every later answer would fail in the same way, and each try may cost something. */
const ENDS_THE_RUN: ReadonlyMap<string, string> = new Map([
  ["daily-limit", "the app's limit on AI calls for today is reached"],
  ["ai_key_refused", "the AI service refused the key"],
]);

const TOO_MANY_REQUESTS = 429;

/** Why the later questions cannot be asked, to follow "because". */
function whyItEnds(error: unknown): string {
  if (error instanceof AppRefused) {
    return error.status === TOO_MANY_REQUESTS
      ? "the app takes no more questions of this role today"
      : error.message;
  }
  return `of a fault: ${error instanceof Error ? error.message : "unknown"}`;
}

type App = Pick<SparkApp, "deskOf">;

export async function askAll(
  app: App,
  questions: readonly SparkQuestion[],
  onAsked: (one: AskedQuestion) => void = () => undefined,
): Promise<QuestionRun> {
  const asked: AskedQuestion[] = [];
  for (const question of questions) {
    let one: AskedQuestion;
    try {
      one = await askOne(app, question);
    } catch (error) {
      const full =
        error instanceof AppRefused && error.status === TOO_MANY_REQUESTS;
      // Before the first answer nothing is lost, and the caller knows what to
      // say. After it the answers may have been paid for, so they are kept.
      if (asked.length === 0 && !full) throw error;
      return { asked, stopped: whyItEnds(error) };
    }
    asked.push(one);
    onAsked(one);
    const ends = one.answers
      .map(({ errorCode }) => ENDS_THE_RUN.get(errorCode ?? ""))
      .find((why) => why !== undefined);
    if (ends !== undefined) return { asked, stopped: ends };
  }
  return { asked, stopped: null };
}

async function askOne(
  app: App,
  question: SparkQuestion,
): Promise<AskedQuestion> {
  const desk = await app.deskOf(question.role);
  try {
    const { turns, judge } = await question.prepare(desk);
    const answers = await desk.asker.talk(turns);
    const faults = judge(answers);
    return { question, said: turns, answers, faults, unasked: null };
  } catch (error) {
    if (!(error instanceof DoesNotFit)) throw error;
    const unasked = error.message;
    return { question, said: question.asks, answers: [], faults: [], unasked };
  }
}
