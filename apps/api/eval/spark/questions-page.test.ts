import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { SPARK_QUESTIONS } from "./questions/index.js";
import { questionsPage } from "./questions-page.js";

const PAGE = resolve(
  import.meta.dirname,
  "../../../../docs/ai/spark-questions.md",
);

it("is the page of the questions as they are now: write it with pnpm eval:spark --page", () => {
  const page = readFileSync(PAGE, "utf8").replaceAll("\r\n", "\n");
  expect(page).toBe(questionsPage(SPARK_QUESTIONS));
});
