import { DEFAULT_ROLE_PERMISSIONS, type Permission } from "../permissions.js";
import { ROLES, type Role } from "../roles.js";
import type { SparkPageName } from "../spark.js";

/**
 * The help guide (#732, ADR 0127): short pages that say how to do one thing in
 * OrderPilot. Settings shows them, and Spark looks them up for "How do I ...?".
 * They are data in this package because both sides need the same text and the
 * same search, and neither should hold a copy that goes out of date alone.
 */

/** The groups a person browses, in this order. Their words are in the web's own files. */
export const HELP_GROUPS = [
  "documents",
  "orders",
  "tasks",
  "lookup",
  "spark",
  "around",
  "account",
  "admin",
] as const;
export type HelpGroup = (typeof HELP_GROUPS)[number];

/** The sections of Settings that a page of the guide may open. A test in the web holds them to its own. */
export const HELP_SECTIONS = [
  "account",
  "privacy",
  "appearance",
  "ai",
  "shortcuts",
  "help",
  "health",
  "pictures",
] as const;
export type HelpSection = (typeof HELP_SECTIONS)[number];

/** Where it is done: a page of the app, a section of Settings, or null when it is done from any page. */
export type HelpPlace =
  | {
      readonly page: Exclude<SparkPageName, "settings"> | null;
      readonly section?: undefined;
    }
  | { readonly page: "settings"; readonly section: HelpSection };

/** One page of the guide, as it is written. */
export type HelpTopicText = HelpPlace & {
  /** The page's own address in Settings, and what an answer of Spark points to. */
  readonly id: string;
  readonly group: HelpGroup;
  /** The task, as a person would say it: "Upload a customer's PO". */
  readonly title: string;
  /** Other ways people ask for it. The search reads these and the title, and nothing else. */
  readonly asks: readonly string[];
  /**
   * Whose job it is, or "everyone". It is said to whoever has another role, so
   * it names the roles that really can, by permission and by task.
   */
  readonly roles: readonly Role[] | "everyone";
  /** One sentence before the steps, or instead of them when the app cannot do it. */
  readonly intro?: string;
  /**
   * What to do, in order. Everything between ** and ** is the name of a thing
   * on the screen, letter by letter as it stands there: a test looks each one
   * up in the app's words, and a browser test looks for it on the page.
   */
  readonly steps: readonly string[];
  /** What is worth knowing: a limit or a surprise. */
  readonly note?: string;
};

/**
 * The roles that hold every one of these permissions, as OrderPilot sets them
 * up. A System admin may change what a role holds, so this says whose job it
 * is and decides nothing: the server does that at each request.
 */
export function rolesWith(...needs: readonly Permission[]): readonly Role[] {
  return ROLES.filter((role) =>
    needs.every((need) => DEFAULT_ROLE_PERMISSIONS[role].includes(need)),
  );
}

const NAME_MARK = "**";

/** A sentence cut into what is a name on the screen and what is not, in its order. */
export function helpParts(
  sentence: string,
): readonly { readonly text: string; readonly name: boolean }[] {
  return sentence
    .split(NAME_MARK)
    .map((text, index) => ({ text, name: index % 2 === 1 }))
    .filter(({ text }) => text !== "");
}

/** Every name of a thing on the screen that a page of the guide uses, once each. */
export function helpNames(
  topic: Pick<HelpTopicText, "intro" | "steps" | "note">,
): readonly string[] {
  const sentences = [topic.intro ?? "", ...topic.steps, topic.note ?? ""];
  const names = sentences.flatMap((sentence) =>
    helpParts(sentence).flatMap(({ text, name }) => (name ? [text] : [])),
  );
  return [...new Set(names)];
}
