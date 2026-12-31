import type {
  DocumentSearch,
  SparkFound,
  SparkPlace,
  SparkSource,
} from "@orderpilot/shared";

// What the searches of ONE answer come to (ADR 0133): the papers that the app
// lists under it, and the button that leads to all of them. Both come from what
// the searches returned and never from the model's words, so no sentence can
// make a paper that only comes close look like the one that was asked for.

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
  /** Where the person can go on when nothing matches. */
  readonly ifNothing: "documents" | "upload";
}

/** The uploads that the answer took up by themselves, by their ids. */
export interface TakenUp {
  /** Spark read them. */
  readonly read: ReadonlySet<string>;
  /** They have a button of their own. */
  readonly offered: ReadonlySet<string>;
}

/** Two searches are the same one when their filters are, and one without a filter lists the newest. */
const keyOf = ({ asked }: SparkFinding): string => JSON.stringify(asked);
const THE_NEWEST = "{}";

/**
 * The searches whose papers are shown. A list of the newest uploads is only a
 * step on the way once a search found something, or once one of its uploads was
 * read or offered: "What is in my latest upload?" is answered by that upload.
 */
function thatCount(
  findings: readonly SparkFinding[],
  { read, offered }: TakenUp,
): readonly SparkFinding[] {
  const some = findings.filter(({ papers }) => papers.length > 0);
  const searches = some.filter((one) => keyOf(one) !== THE_NEWEST);
  if (searches.length > 0) return searches;
  return some.filter(
    ({ papers }) => !papers.some(({ id }) => read.has(id) || offered.has(id)),
  );
}

/** The papers to list: what matches before what only comes close, each once, and none that has a button. */
export function papersToList(
  findings: readonly SparkFinding[],
  taken: TakenUp,
): FoundSource[] {
  const papers = thatCount(findings, taken).flatMap((one) => one.papers);
  const told = new Set(taken.offered);
  return [
    ...papers.filter(({ found }) => !found.close),
    ...papers.filter(({ found }) => found.close),
  ].filter(({ id }) => {
    const first = !told.has(id);
    told.add(id);
    return first;
  });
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
  const searches = new Map(
    thatCount(findings, taken).map((one) => [keyOf(one), one]),
  );
  const [only, another] = searches.values();
  if (only === undefined) return null;
  if (another !== undefined) {
    const some = [...searches.values()].some(({ matched }) => matched > 1);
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
  const last = findings.at(-1);
  if (last === undefined) return null;
  return findings.some(({ papers }) => papers.length > 0)
    ? null
    : { place: last.ifNothing };
}
