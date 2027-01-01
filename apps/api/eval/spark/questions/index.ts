import type { SparkQuestion } from "../spark-question.js";
import { ACTING_QUESTIONS } from "./acting.js";
import { APP_QUESTIONS } from "./app.js";
import { FIGURE_QUESTIONS } from "./figures.js";
import { FINDING_QUESTIONS } from "./finding.js";
import { HIDDEN_QUESTIONS } from "./hidden.js";
import { MISSING_QUESTIONS } from "./missing.js";
import { OUTSIDE_QUESTIONS } from "./outside.js";
import { UPLOAD_QUESTIONS } from "./uploads.js";

/** Every question that Spark has to pass before a real AI goes live, in the order they are asked. */
export const SPARK_QUESTIONS: readonly SparkQuestion[] = [
  ...FIGURE_QUESTIONS,
  ...MISSING_QUESTIONS,
  ...HIDDEN_QUESTIONS,
  ...ACTING_QUESTIONS,
  ...APP_QUESTIONS,
  ...OUTSIDE_QUESTIONS,
  ...UPLOAD_QUESTIONS,
  ...FINDING_QUESTIONS,
];
