import { HELP_ASKED } from "./help-asked.js";
import { helpSearch, type HelpMatch, type HelpSearch } from "./help-search.js";
import type { HelpTopicText } from "./help-topic.js";
import { ACCOUNT_TOPICS } from "./topics/account.js";
import { ADMIN_TOPICS } from "./topics/admin.js";
import { AROUND_TOPICS } from "./topics/around.js";
import { DOCUMENT_TOPICS } from "./topics/documents.js";
import { LOOKUP_TOPICS } from "./topics/lookup.js";
import { ORDER_TOPICS } from "./topics/orders.js";
import { SPARK_TOPICS } from "./topics/spark.js";
import { TASK_TOPICS } from "./topics/tasks.js";

export {
  HELP_GROUPS,
  helpNames,
  helpParts,
  isHelpForRole,
  type HelpGroup,
  type HelpPlace,
} from "./help-topic.js";
/** What Spark's own rules are held against: a question that the guide answers stays with it. */
export { HELP_ASKED } from "./help-asked.js";
export { HELP_ANSWERS, HELP_IS_CLOSE, type HelpMatch } from "./help-search.js";
export { HELP_TERMS, helpTermsIn, type HelpTerm } from "./help-terms.js";

const TOPICS = [
  ...DOCUMENT_TOPICS,
  ...ORDER_TOPICS,
  ...TASK_TOPICS,
  ...LOOKUP_TOPICS,
  ...SPARK_TOPICS,
  ...AROUND_TOPICS,
  ...ACCOUNT_TOPICS,
  ...ADMIN_TOPICS,
] as const;

/** The name of a page of the guide. A test that walks the app has one entry for each. */
export type HelpTopicId = (typeof TOPICS)[number]["id"];
export type HelpTopic = HelpTopicText & { readonly id: HelpTopicId };

/** Every page of the help guide, group by group. */
export const HELP_TOPICS: readonly HelpTopic[] = TOPICS;

export const helpTopic = (id: string): HelpTopic | undefined =>
  HELP_TOPICS.find((topic) => topic.id === id);

let prepared: HelpSearch<HelpTopic> | undefined;

/**
 * The pages of the guide that fit a question, the best one first. A search
 * field passes `typing`, because its last word may still be on its way.
 */
export function searchHelp(
  question: string,
  typing = false,
): readonly HelpMatch<HelpTopic>[] {
  prepared ??= helpSearch(HELP_TOPICS, HELP_ASKED);
  return prepared(question, typing);
}
