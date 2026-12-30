import type { FilingPage } from "./document-filing.service.js";

/** How many documents one page of the refile holds: small enough that no transaction runs long. */
export const REFILE_PAGE_SIZE = 200;

export interface RefileReport {
  readonly scanned: number;
  readonly written: number;
  readonly pages: number;
}

/**
 * Walks every live document, page by page, and rebuilds its filing. It is the
 * second half of the migration's backfill: SQL fills what it can, and this
 * fills what needs the parsers. Running it again writes no row that is right.
 */
export async function refileAll(
  rebuild: (afterId: string | null, size: number) => Promise<FilingPage>,
  size = REFILE_PAGE_SIZE,
): Promise<RefileReport> {
  let scanned = 0;
  let written = 0;
  let pages = 0;
  let cursor: string | null = null;
  do {
    const page = await rebuild(cursor, size);
    scanned += page.scanned;
    written += page.written;
    pages += 1;
    cursor = page.next;
  } while (cursor !== null);
  return { scanned, written, pages };
}
