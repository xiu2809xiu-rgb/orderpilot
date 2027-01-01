import { Inject, Injectable } from "@nestjs/common";
import { Database } from "../../database/database.js";
import { Prisma } from "../../generated/prisma/client.js";
import type { CabinetTerm } from "./domain/cabinet-search.js";
import { partsByDocument, type FoundParts } from "./domain/found-parts.js";
import type { CloseDocument } from "./domain/typed-numbers.js";

/**
 * How close is just close enough, on pg_trgm's scale from 0 to 1. A label
 * counts by its best stretch of letters (`word_similarity`), a number only as a
 * whole. One wrong character inside a part number of eleven gives 0.6, and two
 * products of one maker about 0.2. Two neighbours swapped cost the most of all
 * single mistakes: 0.385 in a part number of eight, the shortest of the demo set (ADR 0133).
 */
const CLOSE_LABEL = 0.6;
const CLOSE_NUMBER = 0.38;
/** What a PO number has to share with a label without its "PO". One wrong digit of four leaves 0.25, and no more than the first digit alike about 0.1. */
const ALIKE_WITHOUT_PO = 0.2;

/** What was typed is a number when it holds a digit, as PO, part and order numbers do. */
const DIGIT = /\d/;

/** The most documents that may come close to one search, before the filters. */
const CLOSEST_MAX = 500;

/**
 * What comes close to a search that found nothing (P-92 step 2, ADR 0130), by
 * the trigrams that pg_trgm cuts a word into. Prisma has no words for them, so
 * these two statements are written by hand. Documents are looked for in one
 * scope, and part numbers only in the documents that were found there.
 */
@Injectable()
export class DocumentCloseRepository {
  constructor(@Inject(Database) private readonly database: Database) {}

  /**
   * The documents of one scope that come close to every term, the closest first.
   * Trigrams alone say so: `TypedNumbers` leaves out what holds another number.
   */
  documentsCloseTo(
    dedupeScope: string,
    terms: readonly CabinetTerm[],
  ): Promise<readonly CloseDocument[]> {
    const measured = Prisma.join(
      terms.flatMap((term, at) => measuresOf(dedupeScope, term, at)),
      " UNION ALL ",
    );
    return this.database.client.$queryRaw<CloseDocument[]>`
      SELECT closest.id, closest."byNumber", f."poKey", f."documentNoKey", f."searchText"
      FROM (
        SELECT best.id, sum(best.closeness) AS closeness,
          COALESCE(array_agg(best.term) FILTER (WHERE best."byNumber"), '{}') AS "byNumber"
        FROM (
          SELECT measured.term, measured.id, max(measured.closeness) AS closeness,
            bool_and(measured."byNumber") AS "byNumber"
          FROM (${measured}) AS measured
          WHERE measured.closeness >= 1
          GROUP BY measured.term, measured.id
        ) AS best
        GROUP BY best.id
        HAVING count(*) = ${terms.length}
        ORDER BY sum(best.closeness) DESC, best.id DESC
        LIMIT ${CLOSEST_MAX}
      ) AS closest
      JOIN "DocumentFiling" f ON f."documentId" = closest.id
      ORDER BY closest.closeness DESC, closest.id DESC`;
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
}

const wordsWithDigits = (text: string): string =>
  text
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => DIGIT.test(word))
    .join(" ");

/**
 * Every way in which a filing can come close to one term, a SELECT each, so
 * that each can use an index of its own. Each says how close, where 1 is just
 * close enough, and whether it is by what may be a number. `%>` and `%` are the operators that the trigram indexes answer.
 * They go by limits of pg_trgm's own, 0.6 and 0.3, which let through all that
 * ours do.
 */
function measuresOf(
  dedupeScope: string,
  { texts: [text], key, type, poNumber }: CabinetTerm,
  term: number,
): readonly Prisma.Sql[] {
  const filings = (
    closeness: Prisma.Sql,
    narrowed: Prisma.Sql,
    byNumber = true,
  ) =>
    Prisma.sql`
      SELECT ${term}::int AS term, f."documentId" AS id, ${closeness} AS closeness, ${byNumber}::boolean AS "byNumber"
      FROM "DocumentFiling" f
      WHERE f."dedupeScope" = ${dedupeScope} ${narrowed}`;
  const numberAlike = (typed: string, column: Prisma.Sql) =>
    filings(
      Prisma.sql`similarity(${typed}, ${column}) / ${CLOSE_NUMBER}::float8`,
      Prisma.sql`AND ${column} % ${typed}`,
    );
  const [poKey, documentNoKey] = [
    Prisma.sql`f."poKey"`,
    Prisma.sql`f."documentNoKey"`,
  ];
  // Most labels hold a "PO". By that word alone "PO 9999999" would come close to them all.
  const alike =
    poNumber === null || !DIGIT.test(text)
      ? Prisma.empty
      : Prisma.sql`AND strict_word_similarity(${wordsWithDigits(text)}, f."searchText") >= ${ALIKE_WITHOUT_PO}::float8`;
  const measures = [
    filings(
      Prisma.sql`word_similarity(${text}, f."searchText") / ${CLOSE_LABEL}::float8`,
      Prisma.sql`AND f."searchText" %> ${text} ${alike}`,
    ),
  ];
  // "4500723" for "PO-4500123": people leave the "PO" out, and the key of the
  // PO number begins with it. In the labels the number is a word of its own. No
  // index here: numbers begin alike, so it would name nearly every document of
  // everybody, and these are the caller's own.
  if (DIGIT.test(text)) {
    measures.push(
      filings(
        Prisma.sql`strict_word_similarity(${text}, f."searchText") / ${CLOSE_NUMBER}::float8`,
        alike,
      ),
    );
  }
  if (type !== null) {
    measures.push(
      filings(
        Prisma.sql`1::float8`,
        Prisma.sql`AND f."docType" = ${type}`,
        false,
      ),
    );
  }
  if (poNumber !== null) measures.push(numberAlike(poNumber, poKey));
  if (key !== null) {
    measures.push(
      numberAlike(key, poKey),
      numberAlike(key, documentNoKey),
      Prisma.sql`
        SELECT ${term}::int, p."documentId", similarity(${key}, p."partKey") / ${CLOSE_NUMBER}::float8, false
        FROM "DocumentFilingPart" p
        JOIN "DocumentFiling" f ON f."documentId" = p."documentId"
        WHERE p."partKey" % ${key} AND f."dedupeScope" = ${dedupeScope}`,
    );
  }
  return measures;
}
