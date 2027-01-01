import { cannotReply, SPARK_UNREADABLE_REPLY } from "./spark-mock-answers.js";
import { SPARK_NO_UPLOADS } from "./spark-mock-order-papers.js";
import { helpResultSchema, type HelpPage } from "./tools/spark-help-results.js";

// What the offline mock says once search_help has answered: the page of the
// guide as it stands, and nothing that the page does not say.

export const SPARK_CANNOT_ACT =
  "I cannot do that for you: I only look things up.";
export const SPARK_ONLY_CLOSE =
  "The help guide has no page on exactly that. These come close:";
const NO_PAGE_EITHER = "The help guide has no page on it either.";

const listed = new Intl.ListFormat("en-GB");

/** One step is a sentence, and several are a list. */
const stepsOf = ({ steps }: HelpPage): string =>
  steps.length === 1
    ? steps.join("")
    : steps.map((step, index) => `${String(index + 1)}. ${step}`).join("\n");

/**
 * The page as it stands. A person whose job it is not reads whose it is, and
 * not the steps: they cannot take them. The page itself has them all.
 */
function pageSentences(page: HelpPage): string {
  const { title, doneBy, doneByAsker, intro, note } = page;
  const body =
    doneBy === null || doneByAsker
      ? [intro, stepsOf(page), note]
      : [`Who does this: ${listed.format(doneBy)}. Your role does not.`, intro];
  return [`**${title}**`, ...body]
    .filter((part) => part !== null && part !== "")
    .join("\n\n");
}

export interface HelpAsked {
  /** Spark was told to do it, and only looks things up. */
  readonly toAct: boolean;
  /** The person was offered the tools that read their uploads. */
  readonly uploads: boolean;
  /** The question asks for papers, and no page of the guide can have them. */
  readonly forPapers: boolean;
}

/** The sentence for what the guide has, from the tool's result alone. */
export function helpSentenceOf(data: unknown, asked: HelpAsked): string {
  const parsed = helpResultSchema.safeParse(data);
  if (!parsed.success) return SPARK_UNREADABLE_REPLY;
  const { covered, words, pages } = parsed.data;
  if (!covered && words.length === 0 && asked.forPapers && !asked.uploads) {
    return SPARK_NO_UPLOADS;
  }
  const first = pages.at(0);
  const parts = asked.toAct ? [SPARK_CANNOT_ACT] : [];
  if (words.length > 0) {
    parts.push(...words.map(({ word, meaning }) => `**${word}**: ${meaning}`));
  } else if (first === undefined) {
    parts.push(asked.toAct ? NO_PAGE_EITHER : cannotReply(asked.uploads));
  } else if (covered) {
    parts.push(pageSentences(first));
  } else {
    const titles = pages.map(({ title }) => `- ${title}`);
    parts.push(`${SPARK_ONLY_CLOSE}\n${titles.join("\n")}`);
  }
  return parts.join("\n\n");
}
