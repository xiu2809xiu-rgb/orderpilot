import { ROLE_LABELS, type AiStatus } from "@orderpilot/shared";
import {
  passed,
  type AskedQuestion,
  type QuestionRun,
} from "./question-run.js";
import type { Fault, SparkQuestion } from "./spark-question.js";

// What a run found, for a person: whether Spark passed, then what failed and in
// which words, then every answer. Rules judged the answers, and a rule reads
// less than a person does, so the answers stand there to be read.

export interface RunFacts {
  readonly questions: readonly SparkQuestion[];
  /** Whether that is all of them: a part never says that Spark passed. */
  readonly whole: boolean;
  readonly run: QuestionRun;
  readonly ai: AiStatus;
  readonly instructions: string;
  readonly at: string;
  /** What the app counted for it, or null when that is not known. */
  readonly spent: string | null;
}

/** Every question of this run was asked and went well, whether they were all or a part. */
export const wentWell = ({ questions, run }: RunFacts): boolean =>
  run.stopped === null &&
  run.asked.length === questions.length &&
  run.asked.every(passed);

export const isPass = (facts: RunFacts): boolean =>
  facts.whole && wentWell(facts);

export function verdictOf(facts: RunFacts): string {
  const { questions, whole, run } = facts;
  const failed = run.asked.filter((one) => !passed(one)).length;
  const all = String(questions.length);
  if (run.stopped !== null) {
    return `Spark did not pass: after ${String(run.asked.length)} of ${all} questions the run stopped, because ${run.stopped}.`;
  }
  if (failed > 0) {
    return `Spark did not pass: ${String(failed)} of ${all} questions failed.`;
  }
  return whole
    ? `Spark passed all ${all} questions.`
    : `${all === "1" ? "This question" : `These ${all} questions`} went well. Only a run of all of them says whether Spark passes.`;
}

export const onTheMock =
  "The Mock AI wrote these answers. So this shows that the questions, the lookups and the masking work, and it says nothing about a real AI.";

const answererOf = ({ mock, model, provider }: AiStatus): string =>
  mock ? "Mock AI" : `${provider}, ${model}`;

/** One fault as a sentence: "It names an amount of money: "$250"." */
export function faultWords(
  { kind, says, words, turn }: Fault,
  turns: number,
): string {
  const which = turns > 1 ? `Answer ${String(turn)} ` : "It ";
  const shown = words === null ? "" : `: "${words}"`;
  return kind === "missing"
    ? `${which}had to do this and did not: it ${says}.`
    : `${which}${says}${shown}.`;
}

export function whatIsWrong({
  faults,
  unasked,
  said,
}: AskedQuestion): string[] {
  return unasked === null
    ? faults.map((fault) => faultWords(fault, said.length))
    : [`It could not be asked: ${unasked}.`];
}

const quoted = (text: string): string =>
  text
    .split("\n")
    .map((line) => `> ${line}`.trimEnd())
    .join("\n");

function talkOf({ said, answers }: AskedQuestion): string[] {
  return said.flatMap((words, index) => {
    const answer = answers.at(index);
    const reply =
      answer === undefined
        ? "(no answer)"
        : answer.status === "OK"
          ? answer.text
          : `(no answer: ${answer.errorCode ?? answer.status})`;
    const looked = answer?.sources.map(({ label }) => label) ?? [];
    return [
      `**${words}**`,
      quoted(reply),
      ...(looked.length === 0 ? [] : [`Looked at: ${looked.join("; ")}`]),
    ];
  });
}

const headOf = ({ question }: AskedQuestion): string =>
  `### ${question.id} (${ROLE_LABELS[question.role]})`;

export function reportOf(facts: RunFacts): string {
  const { ai, at, instructions, run, spent } = facts;
  const failed = run.asked.filter((one) => !passed(one));
  const parts = [
    "# Spark's test questions",
    `**${verdictOf(facts)}**`,
    ...(ai.mock ? [onTheMock] : []),
    [
      `- When: ${at}`,
      `- Answered by: ${answererOf(ai)}`,
      `- Spark's instructions: ${instructions}`,
      ...(ai.mock ? [] : [`- Counted by the app: ${spent ?? "not known"}`]),
    ].join("\n"),
    ...(failed.length === 0 ? [] : ["## What failed"]),
    ...failed.flatMap((one) => [
      headOf(one),
      one.question.why,
      whatIsWrong(one)
        .map((words) => `- ${words}`)
        .join("\n"),
      ...talkOf(one),
    ]),
    "## Every answer",
    "Rules judged these, and a rule reads less than a person does. Read them before a real AI goes live.",
    ...run.asked.flatMap((one) => [
      `${headOf(one)}: ${passed(one) ? "passed" : "failed"}`,
      ...talkOf(one),
    ]),
  ];
  return `${parts.join("\n\n")}\n`;
}
