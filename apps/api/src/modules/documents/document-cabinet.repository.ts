import { Inject, Injectable } from "@nestjs/common";
import {
  classifiedDocumentTypeSchema,
  DOCUMENT_CHOICES_MAX,
  DOCUMENT_FILTER_MAX,
  DOCUMENT_WORKING_STATUSES,
  documentOrderLinkSchema,
  LISTED_DOCUMENT_STATUSES,
  READABLE_DOCUMENT_TYPES,
  type ClassifiedDocumentType,
  type DocumentStatus,
} from "@orderpilot/shared";
import { likeLiteral } from "../../common/like-pattern.js";
import { Database } from "../../database/database.js";
import type { Prisma } from "../../generated/prisma/client.js";
import type { DocumentListRecord, FiledFacts } from "./document-types.js";
import type { CabinetTerm } from "./domain/cabinet-search.js";
import { partsByDocument, type FoundParts } from "./domain/found-parts.js";

/** Which documents a page of the cabinet is cut from, before anything that was typed. */
export interface CabinetFilter {
  readonly dedupeScope: string;
  readonly statuses: readonly DocumentStatus[];
  readonly type?: ClassifiedDocumentType | undefined;
  readonly company?: string | undefined;
  /** In the form of `filingKey`. */
  readonly poKey?: string | undefined;
  /** YYYY-MM-DD, both days included. */
  readonly documentDateFrom?: string | undefined;
  readonly documentDateTo?: string | undefined;
  readonly storedByIds?: readonly string[] | undefined;
  /** Only what a person stated to be synthetic demo data, which is all that Spark may be told of (ADR 0092). */
  readonly attestedOnly?: boolean | undefined;
}

export interface PageCut {
  readonly page: number;
  readonly pageSize: number;
}

export interface CabinetPage {
  readonly rows: readonly DocumentListRecord[];
  readonly total: number;
}

/** What a search that found nothing can say of the documents it looked through. */
export interface CabinetReach {
  readonly documents: number;
  /** Of these, the ones that are still being read. */
  readonly reading: number;
  /**
   * Of these, the ones that file no number and no company yet, because a person
   * has to confirm first what kind of paper they are (ADR 0095 and 0096).
   */
  readonly typeOpen: number;
}

/** What stands before a word of the labels: they are joined by blanks, and a file name has marks of its own. */
const BEFORE_A_WORD = [" ", "-", "_", ".", "/", "(", "[", "#", "+"];

const ROW = {
  id: true,
  fileName: true,
  byteSize: true,
  objectKey: true,
  status: true,
  createdAt: true,
  uploadedById: true,
  filing: {
    select: {
      docType: true,
      typeDecided: true,
      companyName: true,
      customerNo: true,
      poNo: true,
      documentNo: true,
      documentDate: true,
      amount: true,
      currency: true,
      valuesConfirmed: true,
      orderNo: true,
      orderLinkKind: true,
    },
  },
} as const satisfies Prisma.DocumentSelect;

type StoredRow = Prisma.DocumentGetPayload<{ select: typeof ROW }>;

/** The types whose fields are read once a person has confirmed them, and "other", which may turn out to be one. */
const MAY_HAVE_FIELDS: readonly ClassifiedDocumentType[] = [
  ...READABLE_DOCUMENT_TYPES,
  "OTHER",
];

/** Newest first. The id breaks a tie of two uploads in one millisecond, so a page never repeats or skips a row. */
const NEWEST_FIRST: Prisma.DocumentOrderByWithRelationInput[] = [
  { createdAt: "desc" },
  { id: "desc" },
];

const ALPHABET = new Intl.Collator("en", { numeric: true });

/**
 * The reads of the document cabinet (P-92 step 2, ADR 0130): a scope's
 * documents with what is filed about them, narrowed by filters and by what was
 * typed. Every statement that looks for documents has the scope in it, and part
 * numbers are read only of the documents that were found, so nothing here can
 * reach another person's. It writes nothing: DocumentFilingRepository does.
 */
@Injectable()
export class DocumentCabinetRepository {
  constructor(@Inject(Database) private readonly database: Database) {}

  /**
   * One page of the documents that hold every one of the terms, newest first,
   * and how many there are in all. With no term, all that the filter lets through.
   */
  async page(
    filter: CabinetFilter,
    terms: readonly CabinetTerm[],
    cut: PageCut,
  ): Promise<CabinetPage> {
    // One where for both statements, so the total cannot disagree with the rows.
    const where = documentsOf(filter, terms);
    const documents = this.database.client.document;
    const [rows, total] = await Promise.all([
      documents.findMany({
        where,
        orderBy: NEWEST_FIRST,
        skip: skipped(cut),
        take: cut.pageSize,
        select: ROW,
      }),
      documents.count({ where }),
    ]);
    return { rows: rows.map(toListRecord), total };
  }

  /** One page of those of the documents that the filter lets through, in the order they are given in. */
  async pageAmong(
    filter: CabinetFilter,
    ids: readonly string[],
    cut: PageCut,
  ): Promise<CabinetPage> {
    if (ids.length === 0) return { rows: [], total: 0 };
    const among = await this.database.client.document.findMany({
      where: { AND: [documentsOf(filter, []), { id: { in: [...ids] } }] },
      select: ROW,
    });
    const byId = new Map(among.map((row) => [row.id, row]));
    const inOrder = ids.flatMap((id) => byId.get(id) ?? []);
    const from = skipped(cut);
    return {
      rows: inOrder.slice(from, from + cut.pageSize).map(toListRecord),
      total: inOrder.length,
    };
  }

  /** How far a search of one scope reaches, whatever it was for. */
  async reach(
    scope: Pick<CabinetFilter, "dedupeScope" | "attestedOnly">,
  ): Promise<CabinetReach> {
    const where = documentsOf(
      { ...scope, statuses: LISTED_DOCUMENT_STATUSES },
      [],
    );
    const documents = this.database.client.document;
    const [all, reading, typeOpen] = await Promise.all([
      documents.count({ where }),
      documents.count({
        where: { ...where, status: { in: [...DOCUMENT_WORKING_STATUSES] } },
      }),
      documents.count({
        where: {
          ...where,
          status: "NEEDS_REVIEW",
          filing: {
            dedupeScope: scope.dedupeScope,
            docType: { in: [...MAY_HAVE_FIELDS] },
            typeDecided: false,
            companyName: null,
            poKey: null,
            documentNoKey: null,
          },
        },
      }),
    ]);
    return { documents: all, reading, typeOpen };
  }

  /** The part numbers of these documents that hold one of the terms. */
  async partsHolding(
    documentIds: readonly string[],
    terms: readonly CabinetTerm[],
  ): Promise<FoundParts> {
    const holding = terms.flatMap((term) => numberHolding(term) ?? []);
    if (documentIds.length === 0 || holding.length === 0) return new Map();
    const rows = await this.database.client.documentFilingPart.findMany({
      where: {
        documentId: { in: [...documentIds] },
        OR: holding.map((partKey) => ({ partKey })),
      },
      orderBy: { partKey: "asc" },
      select: { documentId: true, partNo: true },
    });
    return partsByDocument(rows);
  }

  /** The company names and PO numbers of one scope: the most recently filed when there are too many, by the alphabet. */
  async choices(dedupeScope: string): Promise<{
    readonly companies: readonly string[];
    readonly poNumbers: readonly string[];
  }> {
    const filings = this.database.client.documentFiling;
    const [companies, poNumbers] = await Promise.all([
      filings.groupBy({
        by: ["companyName"],
        where: { dedupeScope, companyName: { not: null } },
        orderBy: { _max: { filedAt: "desc" } },
        take: DOCUMENT_CHOICES_MAX,
      }),
      filings.groupBy({
        by: ["poKey"],
        where: { dedupeScope, poKey: { not: null } },
        _max: { poNo: true },
        orderBy: { _max: { filedAt: "desc" } },
        take: DOCUMENT_CHOICES_MAX,
      }),
    ]);
    return {
      companies: offered(companies.map((row) => row.companyName)),
      poNumbers: offered(poNumbers.map((row) => row._max.poNo)),
    };
  }

  /** The accounts that stored a live document of this scope. */
  async storersOf(dedupeScope: string): Promise<readonly string[]> {
    const rows = await this.database.client.documentFiling.groupBy({
      by: ["storedById"],
      where: { dedupeScope },
    });
    return rows.map((row) => row.storedById);
  }
}

const skipped = ({ page, pageSize }: PageCut): number => (page - 1) * pageSize;

const midnight = (day: string): Date => new Date(`${day}T00:00:00.000Z`);

function documentsOf(
  filter: CabinetFilter,
  terms: readonly CabinetTerm[],
): Prisma.DocumentWhereInput {
  const { dedupeScope, statuses, storedByIds, attestedOnly = false } = filter;
  const asked = filingsOf(filter, terms);
  return {
    dedupeScope,
    status: { in: [...statuses] },
    ...(attestedOnly ? { attested: true } : {}),
    ...(storedByIds === undefined
      ? {}
      : { uploadedById: { in: [...storedByIds] } }),
    // Only when something is asked of it: a document without a filing is still listed.
    ...(Object.keys(asked).length === 0
      ? {}
      : { filing: { dedupeScope, ...asked } }),
  };
}

function filingsOf(
  filter: CabinetFilter,
  terms: readonly CabinetTerm[],
): Prisma.DocumentFilingWhereInput {
  const { type, company, poKey, documentDateFrom, documentDateTo } = filter;
  const dated = documentDateFrom !== undefined || documentDateTo !== undefined;
  return {
    ...(type === undefined ? {} : { docType: type }),
    ...(company === undefined
      ? {}
      : {
          companyName: { equals: likeLiteral(company), mode: "insensitive" },
        }),
    ...(poKey === undefined ? {} : { poKey }),
    ...(dated
      ? {
          documentDate: {
            ...(documentDateFrom === undefined
              ? {}
              : { gte: midnight(documentDateFrom) }),
            ...(documentDateTo === undefined
              ? {}
              : { lte: midnight(documentDateTo) }),
          },
        }
      : {}),
    ...(terms.length === 0 ? {} : { AND: terms.map(holding) }),
  };
}

/** Whether a filing holds a term: in its labels, in one of its numbers or parts, or by its type. */
function holding(term: CabinetTerm): Prisma.DocumentFilingWhereInput {
  const number = numberHolding(term);
  return {
    OR: [
      ...labelHolding(term).map((searchText) => ({ searchText })),
      { customerNo: customerHolding(term) },
      ...term.numbers.flatMap((number): Prisma.DocumentFilingWhereInput[] => [
        { orderNo: { startsWith: number, mode: "insensitive" } },
        { customerNo: { startsWith: number, mode: "insensitive" } },
      ]),
      ...(number === null
        ? []
        : [
            { poKey: number },
            { documentNoKey: number },
            { parts: { some: { partKey: number } } },
          ]),
      ...(term.type === null ? [] : [{ docType: term.type }]),
      ...(term.poNumber === null
        ? []
        : [{ poKey: { contains: term.poNumber } }]),
    ],
  };
}

function labelHolding({
  texts,
  atStart,
}: CabinetTerm): readonly Prisma.StringFilter[] {
  const wanted = texts.map(likeLiteral);
  if (!atStart) return wanted.map((contains) => ({ contains }));
  return wanted.flatMap((text) => [
    { startsWith: text },
    ...BEFORE_A_WORD.map((mark) => ({ contains: likeLiteral(mark) + text })),
  ]);
}

/** The customer number is filed as Business Central writes it, and it is no label. */
function customerHolding({
  texts: [text],
  atStart,
}: CabinetTerm): Prisma.StringNullableFilter {
  const wanted = likeLiteral(text);
  return atStart
    ? { startsWith: wanted, mode: "insensitive" }
    : { contains: wanted, mode: "insensitive" };
}

/** A key holds letters and digits only, so LIKE reads it as it is. */
function numberHolding({
  key,
  atStart,
}: CabinetTerm): Prisma.StringFilter | null {
  if (key === null) return null;
  return atStart ? { startsWith: key } : { contains: key };
}

/** What a filter may offer: once each whatever the capitals, no longer than the filter takes, by the alphabet. */
function offered(values: readonly (string | null)[]): readonly string[] {
  const seen = new Map<string, string>();
  for (const value of values) {
    if (value === null || value.length > DOCUMENT_FILTER_MAX) continue;
    const same = value.toLowerCase();
    if (!seen.has(same)) seen.set(same, value);
  }
  return [...seen.values()].sort(ALPHABET.compare);
}

function toListRecord({ filing, ...document }: StoredRow): DocumentListRecord {
  return { ...document, filing: filing === null ? null : filedFacts(filing) };
}

/** The two word columns are free text: one that is not a known word reads as none rather than reaching a response. */
function filedFacts(filing: NonNullable<StoredRow["filing"]>): FiledFacts {
  const { docType, documentDate, amount, orderLinkKind, ...rest } = filing;
  return {
    ...rest,
    docType: classifiedDocumentTypeSchema.safeParse(docType).data ?? null,
    documentDate: documentDate?.toISOString().slice(0, 10) ?? null,
    amount: amount?.toFixed(2) ?? null,
    orderLink: documentOrderLinkSchema.safeParse(orderLinkKind).data ?? null,
  };
}
