import type {
  DocumentSearch,
  SparkFound,
  SparkPlace,
  SparkSource,
} from "@orderpilot/shared";

// What the searches of ONE answer come to (ADR 0133): the papers that the app
// lists under it, and the button that leads to all of them. Both come from what
// the searches returned and never from the model's words, so no sentence can
// make a paper that only comes close look like the one that was asked for, and no
// second, wider search can pass for the first.

/** An upload that a search found, as a source that says what is filed about it. */
export type FoundSource = SparkSource & { readonly found: SparkFound };

/** What one search brought. */
export interface SparkFinding {
  /** What was asked for. Nothing at all asks for the newest uploads. */
  readonly asked: DocumentSearch;
  /** The first of them, in the order of the Documents page. */
  readonly papers: readonly FoundSource[];
  /** How many match in all. */
  readonly matched: number;
  /** Where the person can go on when nothing matches, or null when their sign-in has no such page. */
  readonly ifNothing: "documents" | "upload" | null;
}

/** The uploads that the answer took up by themselves, by their ids. */
export interface TakenUp {
  /** Spark read them. */
  readonly read: ReadonlySet<string>;
  /** They have a button of their own. */
  readonly offered: ReadonlySet<string>;
}

/** Two searches are the same one when their filters are, whatever the capitals. One without a filter lists the newest. */
const keyOf = ({ asked }: SparkFinding): string =>
  JSON.stringify(asked).toLowerCase();
const THE_NEWEST = "{}";

/** Each search that was made, once. */
const searchesOf = (
  findings: readonly SparkFinding[],
): readonly SparkFinding[] => [
  ...new Map(findings.map((one) => [keyOf(one), one])).values(),
];

/**
 * The searches whose papers are shown. A list of the newest uploads is only a
 * step on the way once a search found something, or once one of its uploads was
 * read or offered: "What is in my latest upload?" is answered by that upload.
 */
function thatCount(
  findings: readonly SparkFinding[],
  { read, offered }: TakenUp,
): readonly SparkFinding[] {
  const some = searchesOf(findings).filter(({ papers }) => papers.length > 0);
  const searches = some.filter((one) => keyOf(one) !== THE_NEWEST);
  if (searches.length > 0) return searches;
  return some.filter(
    ({ papers }) => !papers.some(({ id }) => read.has(id) || offered.has(id)),
  );
}

/**
 * The papers to list, search by search, and none that has a button. Once more
 * than one search was made, whatever the others found, each paper says which of
 * them found it, and the app writes that above its list.
 */
export function papersToList(
  findings: readonly SparkFinding[],
  taken: TakenUp,
): FoundSource[] {
  const isOneOfSeveral = searchesOf(findings).length > 1;
  return thatCount(findings, taken).flatMap(({ asked, papers }) =>
    papers
      .filter(({ id }) => !taken.offered.has(id))
      .map((paper) =>
        isOneOfSeveral
          ? { ...paper, found: { ...paper.found, searchedBy: asked } }
          : paper,
      ),
  );
}

/**
 * The Documents page with the same search, when more than one paper matched.
 * One paper is its own way. After several searches it is the page alone,
 * because a button cannot say which of them it opens.
 */
export function wayToAll(
  findings: readonly SparkFinding[],
  taken: TakenUp,
): SparkPlace | null {
  const searches = thatCount(findings, taken);
  const [only, another] = searches;
  if (only === undefined) return null;
  if (another !== undefined) {
    const some = searches.some(({ matched }) => matched > 1);
    return some ? { place: "documents" } : null;
  }
  const { asked: filters, matched } = only;
  return matched > 1
    ? { place: "documents", find: { filters, matched } }
    : null;
}

/** Where to go on when no search found a thing. */
export function wayOnFromNothing(
  findings: readonly SparkFinding[],
): SparkPlace | null {
  const place = findings.at(-1)?.ifNothing ?? null;
  const foundSome = findings.some(({ papers }) => papers.length > 0);
  return place === null || foundSome ? null : { place };
}
