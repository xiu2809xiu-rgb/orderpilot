import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { setTimeout as sleep } from "node:timers/promises";
import {
  aiStatusResponseSchema,
  aiUsageTodayResponseSchema,
  ROLE_LABELS,
  type AiUsageToday,
} from "@orderpilot/shared";
import { SPARK_PROMPT_VERSION } from "../../src/modules/spark/domain/spark-instructions.js";
import { askAll, passed } from "./question-run.js";
import { SPARK_QUESTIONS } from "./questions/index.js";
import { questionsPage } from "./questions-page.js";
import { costWords, expectedUse, noRoomToday, spentWords } from "./run-cost.js";
import { NotLikeThis, optionsOf, type RunOptions } from "./run-options.js";
import {
  onTheMock,
  reportOf,
  verdictOf,
  wentWell,
  whatIsWrong,
  type RunFacts,
} from "./run-report.js";
import { AppRefused, SparkApp } from "./spark-app.js";

// `pnpm eval:spark`: asks a running OrderPilot the questions that Spark has to
// pass before a real AI goes live, and says whether it did.
//
//   pnpm eval:spark                      all questions, of the app on this computer
//   pnpm eval:spark --only price-hidden  one of them, or several with commas between
//   pnpm eval:spark --list               what is asked; it asks nothing
//   pnpm eval:spark --page               writes docs/ai/spark-questions.md; it asks nothing
//   pnpm eval:spark --api http://localhost:3100
//
// The app's own .env decides which AI answers. This command holds no key and
// reads none. With the Mock AI it costs nothing and starts at once. With a real
// one it first says what it may cost, and waits for a typed "yes".

const ROOT = resolve(import.meta.dirname, "../../../..");
const PAGE = join(ROOT, "docs/ai/spark-questions.md");
const OUT = join(ROOT, "eval-out");
const REPORT = join(OUT, "spark-report.md");

const say = (line = ""): void => {
  process.stdout.write(`${line}\n`);
};

/** Today's use, or null on the Mock AI, which no limit holds for. */
async function usageToday(
  app: SparkApp,
  mock: boolean,
): Promise<AiUsageToday | null> {
  if (mock) return null;
  const admin = await app.as("SYSTEM_ADMIN");
  return (await admin.read("/ai/usage-today", aiUsageTodayResponseSchema)).data;
}

/** Says what a real AI may cost, and whether a person typed "yes". */
async function mayGoOn(
  questions: number,
  model: string,
  today: AiUsageToday,
): Promise<boolean> {
  const use = expectedUse(questions);
  const noRoom = noRoomToday(use, today);
  if (noRoom !== null) throw new NotLikeThis(noRoom);
  say(`This sends the questions to a real AI: ${model}. Synthetic data only.`);
  for (const line of costWords(use, today)) say(line);
  const terminal = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  try {
    const typed = await terminal.question('Type "yes" to go on: ');
    return typed.trim().toLowerCase() === "yes";
  } finally {
    terminal.close();
  }
}

async function run(app: SparkApp, options: RunOptions): Promise<boolean> {
  const { questions } = options;
  const support = await app.as("SUPPORT");
  const { data: ai } = await support.read("/ai/status", aiStatusResponseSchema);
  const before = await usageToday(app, ai.mock);
  if (before === null) {
    say(onTheMock);
  } else if (!(await mayGoOn(questions.length, ai.model, before))) {
    say("Nothing was asked.");
    return false;
  }
  say();
  const done = await askAll(app, questions, (one) => {
    say(`${passed(one) ? "passed" : "FAILED"}  ${one.question.id}`);
    for (const words of whatIsWrong(one)) say(`        ${words}`);
  });
  // The answers may have cost something, so they are written down whatever becomes of this look.
  const after = await usageToday(app, ai.mock).catch(() => null);
  const facts: RunFacts = {
    questions,
    whole: questions.length === SPARK_QUESTIONS.length,
    run: done,
    ai,
    instructions: SPARK_PROMPT_VERSION,
    at: new Intl.DateTimeFormat("en-GB", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Asia/Singapore",
    }).format(new Date()),
    spent: before && after ? spentWords(before, after) : null,
  };
  mkdirSync(OUT, { recursive: true });
  writeFileSync(REPORT, reportOf(facts));
  say();
  say(verdictOf(facts));
  if (!ai.mock) say(`Counted by the app: ${facts.spent ?? "not known"}.`);
  say(`Every answer is in ${REPORT}. Read them before a real AI goes live.`);
  return wentWell(facts);
}

async function main(): Promise<boolean> {
  const options = optionsOf(process.argv.slice(2), process.env);
  if (options.list) {
    for (const { id, role, asks } of options.questions) {
      say(`${id} (${ROLE_LABELS[role]}): ${asks.join(" / ")}`);
    }
    return true;
  }
  if (options.page) {
    writeFileSync(PAGE, questionsPage(SPARK_QUESTIONS));
    say(`Wrote ${PAGE}.`);
    return true;
  }
  const app = new SparkApp({ base: options.api, send: fetch, wait: sleep });
  try {
    return await run(app, options);
  } finally {
    const left = await app.tidy();
    if (left.length > 0) {
      say(`These stayed in the app: ${left.join(", ")}`);
    }
  }
}

/** What a person can do about it, for the faults that are not the app's or ours. */
function adviceOn(error: unknown): string | null {
  if (error instanceof NotLikeThis) return error.message;
  if (error instanceof AppRefused) {
    return error.code === "DEMO_MODE_DISABLED"
      ? "This run signs in as people of the demo, so the app needs DEMO_MODE=true."
      : `The run ended early: ${error.message}.`;
  }
  // Node says "fetch failed" when nothing listens at the address.
  return error instanceof TypeError && error.message === "fetch failed"
    ? "No app answers there. Start it with pnpm dev, or name it with --api."
    : null;
}

try {
  process.exitCode = (await main()) ? 0 : 1;
} catch (error) {
  const advice = adviceOn(error);
  if (advice === null) throw error;
  say(advice);
  process.exitCode = 2;
}
