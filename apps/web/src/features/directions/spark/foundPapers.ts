import type {
  DocumentSearch,
  SparkFound,
  SparkSource,
} from "@orderpilot/shared";

/** An upload that a search found, as the panel lists it. */
export interface FoundPaper {
  readonly id: string;
  readonly found: SparkFound;
  /** The pages of it that Spark read for the same answer. */
  readonly pages: readonly number[];
}

/** The papers of one search, in its order. */
export interface PaperList {
  readonly key: string;
  /** What the search was for, when the answer made more than one. */
  readonly searchedBy: DocumentSearch | undefined;
  /** True when nothing fits all of that, and these only come close. */
  readonly close: boolean;
  readonly papers: readonly FoundPaper[];
}

/**
 * The papers that an answer lists, search by search, and what else it looked
 * at. A paper that was found and then read has its pages where it is named
 * first, and no chip, so nothing that was read is shown twice.
 */
export function foundPapersOf(sources: readonly SparkSource[]): {
  readonly lists: readonly PaperList[];
  readonly others: readonly SparkSource[];
} {
  const lists = new Map<string, PaperList & { papers: FoundPaper[] }>();
  const listed = new Set<string>();
  for (const { id, found } of sources) {
    if (found === undefined) continue;
    const { searchedBy, close } = found;
    const key = JSON.stringify([searchedBy, close]);
    const list = lists.get(key) ?? { key, searchedBy, close, papers: [] };
    const pages = listed.has(id) ? [] : pagesOf(id, sources);
    list.papers.push({ id, found, pages });
    lists.set(key, list);
    listed.add(id);
  }
  return {
    lists: [...lists.values()],
    others: sources.filter(
      ({ kind, id }) => kind !== "document" || !listed.has(id),
    ),
  };
}

const pagesOf = (paper: string, sources: readonly SparkSource[]): number[] =>
  sources.flatMap(({ kind, id, page }) =>
    kind === "document" && id === paper && page !== undefined ? [page] : [],
  );
