import { Inject, Injectable } from "@nestjs/common";
import {
  onlyReadByAi,
  type ClassifiedDocumentType,
  type DocumentListRow,
  type DocumentSearch,
  type DocumentState,
  type DocumentStatus,
} from "@orderpilot/shared";
import { AppConfig } from "../../config/app-config.js";
import { OrderMasking } from "../orders/domain/order-masking.js";
import type { CabinetReach } from "./document-cabinet.repository.js";
import { DocumentCabinetService } from "./document-cabinet.service.js";
import { DocumentFieldsReadService } from "./document-fields-read.service.js";
import { DocumentSparkAuditor } from "./document-spark-auditor.js";
import type { DocumentActor, DocumentRecord } from "./document-types.js";
import { DocumentRepository } from "./document.repository.js";
import { DocumentFileGate } from "./domain/document-file-gate.js";
import { isLive } from "./domain/document-erasure.js";
import { documentOriginOf } from "./domain/document-origin.js";
import { dedupeScopeOf, isInScope } from "./domain/document-scope.js";
import { promptTextOf } from "./domain/extraction/prompt-text.js";

/** One upload as Spark lists it. Nothing of its content. */
export interface SparkDocumentListed {
  readonly id: string;
  readonly name: string;
  readonly status: DocumentStatus;
  readonly pageCount: number | null;
  readonly uploadedAt: Date;
  /** Whether `get_document` can give its text and fields: its pages are stored and its status is served. */
  readonly readable: boolean;
}

/**
 * One upload that a search found: what the cabinet files about it, in the
 * cleaned form in which a model may read it. Nothing of its pages, and not its amount.
 */
export interface SparkPaper {
  readonly id: string;
  readonly name: string;
  readonly type: ClassifiedDocumentType | null;
  readonly documentNo: string | null;
  readonly poNo: string | null;
  readonly company: string | null;
  readonly customerNo: string | null;
  /** The date printed on it, YYYY-MM-DD. */
  readonly documentDate: string | null;
  readonly state: DocumentState;
  readonly orderNo: string | null;
  /** The part numbers the search found it by. */
  readonly foundParts: readonly string[];
  readonly uploadedAt: Date;
  /** Whether the AI alone stands behind what is filed about it. */
  readonly readByAi: boolean;
}

export type SparkDocumentFind =
  | {
      readonly kind: "found";
      /** The first of them, in the order of the Documents page. */
      readonly papers: readonly SparkPaper[];
      /** How many match in all. */
      readonly matched: number;
      /** True when nothing holds what was asked for, and these only come close. */
      readonly close: boolean;
    }
  /** Nothing matches, and what there was to look through. */
  | ({ readonly kind: "nothing" } & CabinetReach)
  | { readonly kind: "refused" };

/** One field as Spark shows it: its value passed through the same cleaning as the page text, and nothing of where on the page it was. */
export interface SparkDocumentField {
  readonly id: string;
  readonly value: string | null;
  readonly confidence: number;
  readonly uncertain: boolean;
  readonly page: number | null;
  readonly review: string;
}

export type SparkDocumentList =
  | {
      readonly kind: "listed";
      readonly documents: readonly SparkDocumentListed[];
      /** True when more matched than were shown. */
      readonly more: boolean;
    }
  | { readonly kind: "refused" };

export type SparkDocumentRead =
  /** An unknown id, a deleted upload and someone else's upload: one answer, so the model learns nothing about which. */
  | { readonly kind: "not_found" }
  | {
      readonly kind: "refused";
      readonly reason: "price_hidden" | "real_origin";
    }
  | {
      readonly kind: "not_ready";
      readonly id: string;
      readonly status: DocumentStatus;
    }
  | {
      readonly kind: "read";
      readonly id: string;
      readonly name: string;
      readonly status: DocumentStatus;
      readonly pageCount: number;
      /** The page whose text is given, or null when the document has no such page. */
      readonly page: number | null;
      readonly fields: readonly SparkDocumentField[];
      readonly pageText: string;
      readonly truncated: boolean;
      /** How many pieces of the page were left out because they are not visible. Only a count: that text is where an injected instruction hides. */
      readonly hiddenSegmentsDropped: number;
    };

/** Whether Spark may offer to open one upload, and what it is called. Nothing of its content. */
export type SparkDocumentOpen =
  | { readonly kind: "not_found" }
  | {
      readonly kind: "refused";
      /** Told apart so that a data rule is never said to be the person's role. */
      readonly reason: "price_hidden" | "real_origin";
    }
  | {
      readonly kind: "openable";
      readonly id: string;
      readonly name: string;
      readonly pageCount: number | null;
    };

/** What the gate lets through, or why not. */
type Gated =
  | { readonly kind: "open"; readonly document: DocumentRecord }
  | { readonly kind: "not_found" }
  | {
      readonly kind: "refused";
      readonly reason: "price_hidden" | "real_origin";
    };

/** The most uploads one list looks through before it filters: the cut is on the newest, so an old one is never reached. */
const LIST_WINDOW = 50;

/** How many papers one search names. The button under an answer opens all of them. */
export const SPARK_FOUND_MAX = 8;

/**
 * What Spark may read of a person's own uploads (ADR 0092). It is the one gate
 * of Spark's document tools and of an offer to open an upload (ADR 0108), as `DocumentFieldsReadService.open` is of
 * the review routes, and it holds the four rules in one order:
 *
 * 1. The price rule, before any read, so an unknown id gets the same refusal
 *    and the answer says nothing about what exists. A PDF and its fields carry
 *    prices.
 * 2. The scope: a person's own uploads only, and in a demo session only the ones
 *    of that sign-in. Someone else's upload and an unknown id are one answer.
 * 3. The origin: the gateway checks the data rule ONCE per call and knows nothing
 *    about documents, so a document that is not synthetic is refused HERE, with no
 *    name, no field and no word of it. This is the control that keeps real text
 *    from a model, and nothing else in Spark does it.
 * 4. The status: only a read document gives text.
 *
 * Every read row is written before the content is returned and is fatal; a
 * refusal row is best effort (see `DocumentSparkAuditor`).
 */
@Injectable()
export class DocumentSparkReadService {
  private readonly masking = new OrderMasking();
  private readonly gate = new DocumentFileGate();

  constructor(
    @Inject(DocumentRepository) private readonly documents: DocumentRepository,
    @Inject(DocumentFieldsReadService)
    private readonly fields: DocumentFieldsReadService,
    @Inject(DocumentSparkAuditor)
    private readonly auditor: DocumentSparkAuditor,
    @Inject(AppConfig) private readonly config: AppConfig,
    @Inject(DocumentCabinetService)
    private readonly cabinet: DocumentCabinetService,
  ) {}

  /**
   * The person's uploads that match what was asked, as the Documents page finds
   * them (ADR 0133): the same search, and the same rows in the same order. That
   * they were stated to be synthetic is a condition of the search itself, so no
   * total, no close match and no count can tell of a real one.
   */
  async find(
    actor: DocumentActor,
    asked: DocumentSearch,
    traceId: string,
  ): Promise<SparkDocumentFind> {
    if (!this.masking.canSeeAmount(actor.role)) {
      await this.auditor.refused(actor, actor.userId, "price_hidden", traceId);
      return { kind: "refused" };
    }
    const answer = await this.lookedUp(actor, asked);
    // Before any name leaves: a list that the trail cannot show is not given.
    await this.auditor.listed(actor, {
      count: answer.kind === "found" ? answer.papers.length : 0,
      traceId,
    });
    return answer;
  }

  /**
   * The person's newest uploads that Spark may name: only synthetic ones. A
   * real upload is left out whole, name included, so the list cannot be used
   * to learn that one exists.
   */
  async list(
    actor: DocumentActor,
    request: {
      readonly limit: number;
      readonly status: DocumentStatus | undefined;
    },
    traceId: string,
  ): Promise<SparkDocumentList> {
    if (!this.masking.canSeeAmount(actor.role)) {
      await this.auditor.refused(actor, actor.userId, "price_hidden", traceId);
      return { kind: "refused" };
    }
    const recent = await this.documents.recentInScope(
      dedupeScopeOf(actor),
      LIST_WINDOW,
    );
    const mine = recent.filter(
      (document) =>
        isLive(document) &&
        isInScope(document, actor) &&
        this.originOf(document) === "synthetic" &&
        (request.status === undefined || document.status === request.status),
    );
    const shown = mine.slice(0, request.limit);
    await this.auditor.listed(actor, { count: shown.length, traceId });
    return {
      kind: "listed",
      more: mine.length > shown.length,
      documents: shown.map((document) => ({
        id: document.id,
        name: promptTextOf(document.fileName),
        status: document.status,
        pageCount: document.counts?.pages ?? null,
        uploadedAt: document.createdAt,
        readable: this.canRead(document),
      })),
    };
  }

  async read(
    actor: DocumentActor,
    documentId: string,
    request: { readonly page: number; readonly maxCharacters: number },
    traceId: string,
  ): Promise<SparkDocumentRead> {
    const gated = await this.gated(actor, documentId, traceId);
    if (gated.kind !== "open") return gated;
    const { document } = gated;
    if (!this.canRead(document)) {
      await this.auditor.read(actor, documentId, {
        page: null,
        fieldCount: 0,
        characters: 0,
        traceId,
      });
      return { kind: "not_ready", id: document.id, status: document.status };
    }
    const found: SparkDocumentField[] = (
      (await this.fields.fieldsOf(document))?.fields ?? []
    ).map((field) => ({
      id: field.id,
      value: field.value === null ? null : promptTextOf(field.value),
      confidence: field.confidence,
      uncertain: field.uncertain,
      page: field.page,
      review: field.review.status,
    }));
    const pages = await this.documents.pagesOf(document.id);
    const stored = pages.find((candidate) => candidate.pageNo === request.page);
    const visible = (stored?.segments ?? []).filter(
      (segment) => !segment.flags.some((flag) => flag.flag === "hidden"),
    );
    const text = textOf(visible);
    const truncated = text.length > request.maxCharacters;
    const pageText = truncated ? text.slice(0, request.maxCharacters) : text;
    // Before the content leaves: a read the trail cannot show is not made.
    await this.auditor.read(actor, documentId, {
      page: stored === undefined ? null : request.page,
      fieldCount: found.length,
      characters: pageText.length,
      traceId,
    });
    return {
      kind: "read",
      id: document.id,
      name: promptTextOf(document.fileName),
      status: document.status,
      pageCount: pages.length,
      page: stored === undefined ? null : request.page,
      fields: found,
      pageText,
      truncated,
      hiddenSegmentsDropped: (stored?.segments.length ?? 0) - visible.length,
    };
  }

  /**
   * May this person have this upload opened, and what is it called (ADR 0108).
   * The same first three rules as a read, and none of its text. An upload in
   * any state can be opened: the review page says which state it is in. The
   * row is written before the name is given, and is fatal.
   */
  async openable(
    actor: DocumentActor,
    documentId: string,
    traceId: string,
  ): Promise<SparkDocumentOpen> {
    const gated = await this.gated(actor, documentId, traceId);
    if (gated.kind !== "open") return gated;
    const { document } = gated;
    await this.auditor.offered(actor, document.id, traceId);
    return {
      kind: "openable",
      id: document.id,
      name: promptTextOf(document.fileName),
      pageCount: document.counts?.pages ?? null,
    };
  }

  private async lookedUp(
    actor: DocumentActor,
    asked: DocumentSearch,
  ): Promise<SparkDocumentFind> {
    // Where the deployment's data is real, not even a file that somebody stated
    // to be synthetic counts as it, so there is nothing to look through.
    if (documentOriginOf(this.config.dataOrigin, true) !== "synthetic") {
      return { kind: "nothing", documents: 0, reading: 0, typeOpen: 0 };
    }
    const { data, meta } = await this.cabinet.list(
      actor,
      { ...asked, page: 1, pageSize: SPARK_FOUND_MAX },
      ONLY_ATTESTED,
    );
    if (meta.total === 0) {
      const reach = await this.cabinet.reach(actor, ONLY_ATTESTED);
      return { kind: "nothing", ...reach };
    }
    return {
      kind: "found",
      papers: data.map(paperOf),
      matched: meta.total,
      close: meta.close,
    };
  }

  /** The price rule, the scope and the origin, in that order, each refusal audited. */
  private async gated(
    actor: DocumentActor,
    documentId: string,
    traceId: string,
  ): Promise<Gated> {
    if (!this.masking.canSeeAmount(actor.role)) {
      await this.auditor.refused(actor, documentId, "price_hidden", traceId);
      return { kind: "refused", reason: "price_hidden" };
    }
    const document = await this.documents.findById(documentId);
    if (document === null || !isLive(document)) {
      await this.auditor.refused(actor, documentId, "not_found", traceId);
      return { kind: "not_found" };
    }
    if (!isInScope(document, actor)) {
      await this.auditor.refused(actor, documentId, "out_of_scope", traceId);
      return { kind: "not_found" };
    }
    if (this.originOf(document) !== "synthetic") {
      await this.auditor.refused(actor, documentId, "real_origin", traceId);
      return { kind: "refused", reason: "real_origin" };
    }
    return { kind: "open", document };
  }

  private originOf(document: DocumentRecord) {
    return documentOriginOf(this.config.dataOrigin, document.attested);
  }

  private canRead(document: DocumentRecord): boolean {
    return this.gate.canServe({
      status: document.status,
      counts: document.counts,
      objectDeletedAt: document.objectDeletedAt,
    });
  }
}

const ONLY_ATTESTED = { attestedOnly: true };

function paperOf(row: DocumentListRow): SparkPaper {
  return {
    id: row.id,
    name: promptTextOf(row.name),
    type: row.type,
    documentNo: cleaned(row.documentNo),
    poNo: cleaned(row.poNo),
    company: cleaned(row.company),
    customerNo: cleaned(row.customerNo),
    documentDate: row.documentDate,
    state: row.state,
    orderNo: row.orderNo,
    foundParts: row.foundParts.map(promptTextOf),
    uploadedAt: new Date(row.createdAt),
    readByAi: onlyReadByAi(row),
  };
}

const cleaned = (text: string | null): string | null =>
  text === null ? null : promptTextOf(text);

/** Pieces of a page in reading order: a row is one line, and the pieces of a row are one space apart. */
function textOf(
  segments: readonly { readonly row: number; readonly text: string }[],
): string {
  const lines = new Map<number, string[]>();
  for (const segment of segments) {
    const line = lines.get(segment.row) ?? [];
    line.push(promptTextOf(segment.text));
    lines.set(segment.row, line);
  }
  return [...lines.entries()]
    .sort(([a], [b]) => a - b)
    .map(([, words]) => words.join(" "))
    .join("\n");
}
