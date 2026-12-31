import type { SparkFound, SparkSource } from "@orderpilot/shared";

/** An upload that a search found, as the panel lists it. */
export interface FoundPaper {
  readonly id: string;
  readonly found: SparkFound;
  /** The pages of it that Spark read for the same answer. */
  readonly pages: readonly number[];
}

/**
 * The papers that an answer lists, and what else it looked at. A paper that was
 * found and then read stands in the list with its pages and nowhere else, so
 * nothing is shown twice.
 */
export function foundPapersOf(sources: readonly SparkSource[]): {
  readonly papers: readonly FoundPaper[];
  readonly others: readonly SparkSource[];
} {
  const papers = sources.flatMap(({ id, found }) =>
    found === undefined ? [] : [{ id, found, pages: pagesOf(id, sources) }],
  );
  const listed = new Set(papers.map(({ id }) => id));
  return {
    papers,
    others: sources.filter(
      ({ kind, id }) => kind !== "document" || !listed.has(id),
    ),
  };
}

const pagesOf = (paper: string, sources: readonly SparkSource[]): number[] =>
  sources.flatMap(({ kind, id, page }) =>
    kind === "document" && id === paper && page !== undefined ? [page] : [],
  );
