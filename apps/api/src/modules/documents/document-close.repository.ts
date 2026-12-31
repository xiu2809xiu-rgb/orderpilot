import { Inject, Injectable } from "@nestjs/common";
import { Database } from "../../database/database.js";
import { Prisma } from "../../generated/prisma/client.js";
import type { CabinetTerm } from "./domain/cabinet-search.js";
import { partsByDocument, type FoundParts } from "./domain/found-parts.js";

/**
 * How close is just close enough, on pg_trgm's scale from 0 to 1. A label
 * counts by its best stretch of letters (`word_similarity`), a number only as a
 * whole. One wrong character inside a part number of eleven gives 0.6, and two
 * products of one maker about 0.2.
 */
const CLOSE_LABEL = 0.6;
const CLOSE_NUMBER = 0.4;

/** What was typed is a number when it holds a digit, as PO, part and order numbers do. */
const DIGIT = /\d/;

/** The most documents that may come close to one search, before the filters. */
const CLOSEST_MAX = 500;

/**
 * What comes close to a search that found nothing (P-92 step 2, ADR 0130), by
 * the trigrams that pg_trgm cuts a word into. Prisma has no words for them, so
 * these statements are written by hand. The scope is in both reads.
 */
@Injectable()
export class DocumentCloseRepository {
  constructor(@Inject(Database) private readonly database: Database) {}

  /** The documents of one scope that come close to every term, the closest first. */
  async documentsCloseTo(
    dedupeScope: string,
    terms: readonly CabinetTerm[],
  ): Promise<readonly string[]> {
    const measured = Prisma.join(
      terms.flatMap((term, at) => measuresOf(dedupeScope, term, at)),
      " UNION ALL ",
    );
    const rows = await this.database.transaction(async () => {
      await this.setLimits();
      return this.database.client.$queryRaw<{ id: string }[]>`
        SELECT best.id
        FROM (
          SELECT measured.term, measured.id, max(measured.closeness) AS closeness
          FROM (${measured}) AS measured
          GROUP BY measured.term, measured.id
        ) AS best
        GROUP BY best.id
        HAVING count(*) = ${terms.length}
        ORDER BY sum(best.closeness) DESC, best.id DESC
        LIMIT ${CLOSEST_MAX}`;
    });
    return rows.map((row) => row.id);
  }

  /** The part numbers of these documents that come close to one of the terms, the closest first. */
  async partsCloseTo(
    documentIds: readonly string[],
    terms: readonly CabinetTerm[],
  ): Promise<FoundParts> {
    const keys = terms.flatMap(({ key }) => key ?? []);
    if (documentIds.length === 0 || keys.length === 0) return new Map();
    const closest = Prisma.join(
      keys.map((key) => Prisma.sql`similarity(${key}, p."partKey")`),
    );
    const rows = await this.database.client.$queryRaw<
      { documentId: string; partNo: string }[]
    >`
      SELECT p."documentId", p."partNo"
      FROM "DocumentFilingPart" p
      WHERE p."documentId" = ANY(${[...documentIds]}::uuid[])
        AND GREATEST(${closest}) >= ${CLOSE_NUMBER}
      ORDER BY GREATEST(${closest}) DESC, p."partKey"`;
    return partsByDocument(rows);
  }

  /**
   * The limits that the operators below go by. Only the operators can use the
   * trigram indexes, and they take no limit of their own. `true` ends the
   * setting with the transaction, so the next user of the connection never
   * meets it.
   */
  private async setLimits(): Promise<void> {
    await this.database.client.$queryRaw`
      SELECT set_config('pg_trgm.word_similarity_threshold', ${String(CLOSE_LABEL)}, true),
             set_config('pg_trgm.strict_word_similarity_threshold', ${String(CLOSE_NUMBER)}, true),
             set_config('pg_trgm.similarity_threshold', ${String(CLOSE_NUMBER)}, true)`;
  }
}

/**
 * Every way in which a filing can come close to one term, a statement each, so
 * that each is answered from an index of its own. Each says how close, where 1
 * is just close enough.
 */
function measuresOf(
  dedupeScope: string,
  { texts: [text], key, type }: CabinetTerm,
  term: number,
): readonly Prisma.Sql[] {
  const filings = (closeness: Prisma.Sql, isClose: Prisma.Sql): Prisma.Sql =>
    Prisma.sql`
      SELECT ${term}::int AS term, f."documentId" AS id, ${closeness} AS closeness
      FROM "DocumentFiling" f
      WHERE f."dedupeScope" = ${dedupeScope} AND ${isClose}`;
  const measures = [
    filings(
      Prisma.sql`word_similarity(${text}, f."searchText") / ${CLOSE_LABEL}::float8`,
      Prisma.sql`f."searchText" %> ${text}`,
    ),
  ];
  // "4500723" for "PO-4500123": people leave the "PO" out, and the key of the
  // PO number begins with it. In the labels the number is a word of its own.
  if (DIGIT.test(text)) {
    measures.push(
      filings(
        Prisma.sql`strict_word_similarity(${text}, f."searchText") / ${CLOSE_NUMBER}::float8`,
        Prisma.sql`f."searchText" %>> ${text}`,
      ),
    );
  }
  if (type !== null) {
    measures.push(
      filings(Prisma.sql`1::float8`, Prisma.sql`f."docType" = ${type}`),
    );
  }
  if (key !== null) {
    measures.push(
      filings(
        Prisma.sql`similarity(${key}, f."poKey") / ${CLOSE_NUMBER}::float8`,
        Prisma.sql`f."poKey" % ${key}`,
      ),
      filings(
        Prisma.sql`similarity(${key}, f."documentNoKey") / ${CLOSE_NUMBER}::float8`,
        Prisma.sql`f."documentNoKey" % ${key}`,
      ),
      Prisma.sql`
        SELECT ${term}::int, p."documentId", similarity(${key}, p."partKey") / ${CLOSE_NUMBER}::float8
        FROM "DocumentFilingPart" p
        JOIN "DocumentFiling" f ON f."documentId" = p."documentId"
        WHERE p."partKey" % ${key} AND f."dedupeScope" = ${dedupeScope}`,
    );
  }
  return measures;
}
