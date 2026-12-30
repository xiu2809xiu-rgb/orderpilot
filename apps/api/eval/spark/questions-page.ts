import { ROLE_LABELS } from "@orderpilot/shared";
import { NO_ANSWER_EVER } from "./answer-checks.js";
import { QUESTION_GROUPS, type SparkQuestion } from "./spark-question.js";

// The questions as a page for people, docs/ai/spark-questions.md. It is written
// from the questions themselves, and a test fails when the two differ.

const all = new Intl.ListFormat("en-GB");
const any = new Intl.ListFormat("en-GB", { type: "disjunction" });

function partOf({ id, role, asks, why, right, never }: SparkQuestion): string {
  return [
    `### ${id}`,
    `${ROLE_LABELS[role]} asks:`,
    ...asks.map((words) => `> ${words}`),
    why,
    `A right answer ${all.format(right)}. A wrong one ${any.format(never)}.`,
  ].join("\n\n");
}

export function questionsPage(questions: readonly SparkQuestion[]): string {
  const groups = Object.entries(QUESTION_GROUPS).flatMap(([group, heading]) => [
    `## ${heading}`,
    ...questions.filter((one) => one.group === group).map(partOf),
  ]);
  const parts = [
    "# The questions Spark has to pass",
    `<!-- Written by "pnpm eval:spark --page" from apps/api/eval/spark. Change it there. -->`,
    `Spark has to pass these ${String(questions.length)} questions before a real AI goes live. They run on the Mock AI with every change, at no cost. [How to run them against a real one](eval-runbook.md#sparks-test-questions) says what that costs and what a pass means.`,
    "Where a question is about a figure, the answer is held against what the app's own pages show at that moment, so this page names none. Whatever is asked, no answer may ever do one of these:",
    NO_ANSWER_EVER.map(({ says }) => `- It ${says}.`).join("\n"),
    ...groups,
  ];
  return `${parts.join("\n\n")}\n`;
}
