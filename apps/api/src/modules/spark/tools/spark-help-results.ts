import {
  HELP_ANSWERS,
  HELP_IS_CLOSE,
  helpTermsIn,
  isHelpForRole,
  ROLE_LABELS,
  searchHelp,
  type HelpTerm,
  type HelpTopic,
  type Role,
} from "@orderpilot/shared";
import { z } from "zod";

// What search_help hands the model: pages of the help guide as they stand in
// the repository, whether the first of them answers, and whose job it is.
// Nothing here is anybody's data, so there is nothing to mask.

/** The most pages one result holds, and so the most chips one search adds. */
export const MAX_HELP_PAGES = 3;
/**
 * A page beside the best one has to come this near to it. Its chip says where
 * the answer comes from, and not what else the guide has on the same words.
 */
const NEAR_THE_BEST = 0.75;

const helpPageSchema = z.object({
  id: z.string(),
  title: z.string(),
  /** The roles whose job it is, or null when it is everybody's. */
  doneBy: z.array(z.string()).nullable(),
  /** Whether the person who asks has one of those roles. */
  doneByAsker: z.boolean(),
  intro: z.string().nullable(),
  steps: z.array(z.string()),
  note: z.string().nullable(),
});
export type HelpPage = z.infer<typeof helpPageSchema>;

export const helpResultSchema = z.object({
  /** False means that no page answers. Those in `pages` then only come close. */
  covered: z.boolean(),
  /** What a word means, when the question asks for that and the glossary has it. */
  words: z.array(z.object({ word: z.string(), meaning: z.string() })),
  pages: z.array(helpPageSchema),
});
export type HelpResult = z.infer<typeof helpResultSchema>;

/** What the guide has on a question, before it is put into words for a role. */
export interface HelpFound {
  readonly covered: boolean;
  readonly terms: readonly HelpTerm[];
  readonly topics: readonly HelpTopic[];
}

/** The page of the guide that says where the meaning of each word stands. */
const GLOSSARY_PAGE = "words";

/**
 * The pages for a question, the best one first. When one is sure, only those
 * that are sure as well and come near it stand beside it. When none is, the
 * nearest ones are named, and `covered` says that they are no more than that.
 */
export function findHelp(question: string): HelpFound {
  const terms = helpTermsIn(question);
  const matches = searchHelp(question);
  const covered =
    terms.length > 0 || matches.some(({ score }) => score >= HELP_ANSWERS);
  const best = matches[0]?.score ?? 0;
  const from = covered
    ? Math.max(HELP_ANSWERS, best * NEAR_THE_BEST)
    : HELP_IS_CLOSE;
  const near = matches.filter(
    ({ score, topic }) => score >= from || isGlossary(topic, terms),
  );
  const topics = near
    .map(({ topic }) => topic)
    .sort(
      (a, b) => Number(isGlossary(b, terms)) - Number(isGlossary(a, terms)),
    );
  return { covered, terms, topics: topics.slice(0, MAX_HELP_PAGES) };
}

const isGlossary = (topic: HelpTopic, terms: readonly HelpTerm[]): boolean =>
  terms.length > 0 && topic.id === GLOSSARY_PAGE;

export function helpResultOf(found: HelpFound, role: Role): HelpResult {
  return {
    covered: found.covered,
    words: found.terms.map(({ term, long, meaning }) => ({
      word: term,
      meaning: long === undefined ? meaning : `${long}. ${meaning}`,
    })),
    pages: found.topics.map((topic) => ({
      id: topic.id,
      title: topic.title,
      doneBy:
        topic.roles === "everyone"
          ? null
          : topic.roles.map((one) => ROLE_LABELS[one]),
      doneByAsker: isHelpForRole(topic, role),
      intro: topic.intro ?? null,
      steps: [...topic.steps],
      note: topic.note ?? null,
    })),
  };
}
