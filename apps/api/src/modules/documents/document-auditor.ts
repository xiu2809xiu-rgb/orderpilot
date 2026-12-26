import { Inject, Injectable, Logger } from "@nestjs/common";
import type {
  AuditActor,
  DocumentCounts,
  DocumentReason,
  DocumentRefusal,
  ReadableDocumentType,
} from "@orderpilot/shared";
import { AuditService } from "../../audit/audit.service.js";
// One sampler for every upload route: the picture module's class, not a copy.
import { RefusalSampler } from "../profile-pictures/domain/refusal-sampler.js";
import { DocumentClock } from "./document-clock.js";
import type {
  DocumentActor,
  DocumentRecord,
  DocumentRequest,
} from "./document-types.js";

function actorOf(actor: DocumentActor): AuditActor {
  return { kind: "user", userId: actor.userId, role: actor.role };
}

/** The job that reads a document acts for no signed-in person: the row says whose document it is. */
const READER: AuditActor = { kind: "system", name: "document-reader" };

/**
 * Refusals that cost one look at the bytes and say nothing about a person's
 * intent: a repeat is noise, so one row per person and reason a minute is
 * enough. Every other refusal (active content, encrypted, a zip bomb, a macro,
 * a formula in a CSV, rate limited) is written each time, as the data rules
 * ask for security refusals.
 */
const SAMPLED: ReadonlySet<DocumentRefusal> = new Set([
  "wrong_type",
  "too_large",
  "empty",
  "not_pdf",
  "not_png",
  "not_jpeg",
  "not_xlsx",
  "not_csv",
  "cut_off",
  "interrupted",
]);

export interface RefusalFacts {
  /** The PDF name the scan found, from its fixed list. */
  readonly matched?: string;
  /** For rate_limited: the window that was full. */
  readonly window?: "hour" | "day";
}

/**
 * Writes the audit rows of the document routes, as the person who acted.
 * Flat scalars only: a hash, sizes, codes. Never the bytes, and never the file
 * name (a name is a person's own words and the audit view does not mask it).
 * The rows of a change join the caller's transaction. A refusal changes
 * nothing, so it is written outside any transaction and a failed write is
 * logged and never changes the answer.
 *
 * A key named `reason` would be shown masked to everyone but the auditor, so
 * the reason is `reasonCode`.
 */
@Injectable()
export class DocumentAuditor {
  private readonly logger = new Logger(DocumentAuditor.name);
  private readonly sampler = new RefusalSampler();

  constructor(
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(DocumentClock) private readonly clock: DocumentClock,
  ) {}

  async uploaded(
    actor: DocumentActor,
    document: DocumentRecord,
    request: DocumentRequest,
  ): Promise<void> {
    await this.audit.record({
      actor: actorOf(actor),
      action: "document.uploaded",
      entityType: "Document",
      entityId: document.id,
      summary: `${actor.displayName} uploaded a document`,
      changes: {
        documentId: document.id,
        byteSize: document.byteSize,
        sha256: document.sha256,
        attested: document.attested,
        attestedById: document.attestedById ?? "",
        demoSession: actor.demo,
      },
      ip: request.ip,
      traceId: request.traceId,
    });
  }

  /** The same file sent again while the first is unfinished: nothing was stored. */
  async duplicateReturned(
    actor: DocumentActor,
    document: DocumentRecord,
    request: DocumentRequest,
  ): Promise<void> {
    // A duplicate is not counted by the upload limit, so a loop of one file would write a row each time: one a minute.
    if (
      !this.sampler.shouldWrite(
        `${actor.userId}|duplicate|${document.id}`,
        this.clock.now(),
      )
    ) {
      return;
    }
    await this.writeQuietly(actor, request, {
      action: "document.duplicate-returned",
      entityType: "Document",
      entityId: document.id,
      summary: `${actor.displayName} sent a document that was already stored`,
      changes: {
        documentId: document.id,
        sha256: document.sha256,
        demoSession: actor.demo,
      },
    });
  }

  async uploadRefused(
    actor: DocumentActor,
    code: DocumentRefusal,
    request: DocumentRequest,
    facts: RefusalFacts = {},
  ): Promise<void> {
    if (
      SAMPLED.has(code) &&
      !this.sampler.shouldWrite(`${actor.userId}|${code}`, this.clock.now())
    ) {
      return;
    }
    await this.writeQuietly(actor, request, {
      action: "document.upload-refused",
      entityType: "User",
      entityId: actor.userId,
      summary: `${actor.displayName} was refused uploading a document`,
      changes: {
        reasonCode: code,
        outcome: "refused",
        matchedName: facts.matched ?? "",
        window: facts.window ?? "",
        demoSession: actor.demo,
      },
    });
  }

  // ---- Reading the text (P-18, step 2) ------------------------------------
  // Flat scalars only, as above: counts and codes, never the text and never the name.

  /** Joins the caller's transaction, so the row says the pages are stored exactly when READING moves to EXTRACTING. */
  async read(
    document: DocumentRecord,
    counts: DocumentCounts,
    traceId: string,
  ): Promise<void> {
    await this.audit.record({
      actor: READER,
      action: "document.read",
      entityType: "Document",
      entityId: document.id,
      summary: "A document was read",
      changes: {
        documentId: document.id,
        runNo: document.runNo,
        uploadedById: document.uploadedById,
        pages: counts.pages,
        segments: counts.segments,
        characters: counts.characters,
        hidden: counts.hidden,
      },
      traceId,
    });
  }

  /**
   * A document the reader refused, written every time and never sampled: it is a
   * security refusal. Joins the caller's transaction. `findings` are the short
   * words of the scan, such as javascript and embedded_file.
   */
  async refused(
    document: DocumentRecord,
    code: DocumentReason,
    findings: readonly string[],
    traceId: string,
  ): Promise<void> {
    await this.audit.record({
      actor: READER,
      action: "document.refused",
      entityType: "Document",
      entityId: document.id,
      summary: "A document was refused when it was read",
      changes: {
        documentId: document.id,
        runNo: document.runNo,
        uploadedById: document.uploadedById,
        reasonCode: code,
        findings: findings.join(","),
        outcome: "refused",
      },
      traceId,
    });
  }

  /** A stored document that was not read, for a reason that is not a fault of the file: a scan, or a file nobody stated synthetic. */
  async notRead(
    document: DocumentRecord,
    code: DocumentReason,
    traceId: string,
  ): Promise<void> {
    await this.audit.record({
      actor: READER,
      action: "document.not-read",
      entityType: "Document",
      entityId: document.id,
      summary: "A document was stored and not read",
      changes: {
        documentId: document.id,
        runNo: document.runNo,
        uploadedById: document.uploadedById,
        reasonCode: code,
      },
      traceId,
    });
  }

  async readFailed(
    document: DocumentRecord,
    code: DocumentReason,
    traceId: string,
  ): Promise<void> {
    await this.audit.record({
      actor: READER,
      action: "document.read-failed",
      entityType: "Document",
      entityId: document.id,
      summary: "Reading a document failed",
      changes: {
        documentId: document.id,
        runNo: document.runNo,
        uploadedById: document.uploadedById,
        reasonCode: code,
      },
      traceId,
    });
  }

  /** The stored copy of a refused document is gone. A failed write is logged and changes nothing. */
  async objectDeleted(
    document: DocumentRecord,
    traceId: string,
  ): Promise<void> {
    try {
      await this.audit.record({
        actor: READER,
        action: "document.object-deleted",
        entityType: "Document",
        entityId: document.id,
        summary: "The stored copy of a refused document was deleted",
        changes: { documentId: document.id, runNo: document.runNo },
        traceId,
      });
    } catch (error) {
      this.logger.error(
        {
          traceId,
          errorName: error instanceof Error ? error.name : "NonError",
        },
        "Could not audit the deletion of a refused document",
      );
    }
  }

  /** A person started a new run of a failed document. Joins the caller's transaction. */
  async retried(
    actor: DocumentActor,
    document: DocumentRecord,
    request: DocumentRequest,
  ): Promise<void> {
    await this.audit.record({
      actor: actorOf(actor),
      action: "document.retried",
      entityType: "Document",
      entityId: document.id,
      summary: `${actor.displayName} read a failed document again`,
      changes: {
        documentId: document.id,
        runNo: document.runNo,
        retryCount: document.retryCount,
        // Which step starts again: the fields when the pages are stored, else the read.
        phase: document.counts === null ? "read" : "fields",
        demoSession: actor.demo,
      },
      ip: request.ip,
      traceId: request.traceId,
    });
  }

  // ---- Drawing the stored file (P-18, step 3) -----------------------------

  /**
   * A role that may not see prices asked for a stored PDF, which carries them.
   * A security refusal, so it is written every time and never sampled (the
   * permissions guard writes each of its refusals the same way). The row names
   * the id the caller asked for and never a file name.
   */
  async fileRefused(
    actor: DocumentActor,
    documentId: string,
    request: DocumentRequest,
  ): Promise<void> {
    await this.writeQuietly(actor, request, {
      action: "document.file-refused",
      entityType: "Document",
      entityId: documentId,
      summary: `${actor.displayName} was refused the stored file of a document`,
      changes: {
        reasonCode: "price_masked",
        outcome: "refused",
        demoSession: actor.demo,
      },
    });
  }

  // ---- Reading the fields (P-18, step 5) -----------------------------------
  // Flat scalars, the job as the actor. Never a value, a name or a file name.

  /** What reading the fields found, as counts. Joins the caller's transaction, so the row says NEEDS_REVIEW exactly when its fields are stored. */
  async fieldsRead(
    document: DocumentRecord,
    traceId: string,
    facts: {
      /** The type whose reader read the fields. */
      readonly readAs: ReadableDocumentType;
      readonly fields: number;
      readonly toCheck: number;
      readonly lines: number;
      readonly mock: boolean;
      readonly model: string;
      readonly promptVersion: string;
    },
  ): Promise<void> {
    await this.audit.record({
      actor: READER,
      action: "document.fields-read",
      entityType: "Document",
      entityId: document.id,
      summary: "The fields of a document were read",
      changes: {
        documentId: document.id,
        runNo: document.runNo,
        uploadedById: document.uploadedById,
        readAs: facts.readAs,
        fields: facts.fields,
        toCheck: facts.toCheck,
        lines: facts.lines,
        mock: facts.mock,
        model: facts.model,
        promptVersion: facts.promptVersion,
      },
      traceId,
    });
  }

  /**
   * What reading the type found, as codes and counts (A-1, ADR 0095). Never the
   * cited words, a title, a file name or an answer. Joins the caller's
   * transaction, so the row says what the run did exactly when the type is stored.
   * `fieldsNext` says whether the run went on to a reader at once: only a clear PO draft does (ADR 0096).
   */
  async classified(
    document: DocumentRecord,
    traceId: string,
    facts: {
      readonly type: string;
      readonly certainty: string;
      readonly confidence: number;
      readonly uncertain: boolean;
      readonly reasons: readonly string[];
      readonly evidence: string;
      readonly fieldsNext: boolean;
      readonly mock: boolean;
      readonly model: string;
      readonly promptVersion: string;
    },
  ): Promise<void> {
    await this.audit.record({
      actor: READER,
      action: "document.classified",
      entityType: "Document",
      entityId: document.id,
      summary: "The type of a document was read",
      changes: {
        documentId: document.id,
        runNo: document.runNo,
        uploadedById: document.uploadedById,
        type: facts.type,
        certainty: facts.certainty,
        confidence: facts.confidence,
        uncertain: facts.uncertain,
        reasons: facts.reasons.join(","),
        evidence: facts.evidence,
        fieldsNext: facts.fieldsNext,
        mock: facts.mock,
        model: facts.model,
        promptVersion: facts.promptVersion,
      },
      traceId,
    });
  }

  // ---- Reading pictures with a model (ADR 0085) --------------------------------
  // Flat scalars only: counts and codes. Never a line, an image or an answer.

  /** One picture was read by a model and its lines stored. Joins the caller's transaction. */
  async pageReadByModel(
    document: DocumentRecord,
    traceId: string,
    facts: {
      readonly page: number;
      readonly clear: number;
      readonly faint: number;
      readonly unsure: number;
      readonly leftOut: number;
      readonly model: string;
      readonly promptVersion: string;
      readonly inputTokens: number;
      readonly outputTokens: number;
    },
  ): Promise<void> {
    await this.audit.record({
      actor: READER,
      action: "document.page-read-by-model",
      entityType: "Document",
      entityId: document.id,
      summary: "A page picture was read by a vision model",
      changes: {
        documentId: document.id,
        runNo: document.runNo,
        uploadedById: document.uploadedById,
        page: facts.page,
        clear: facts.clear,
        faint: facts.faint,
        unsure: facts.unsure,
        leftOut: facts.leftOut,
        model: facts.model,
        promptVersion: facts.promptVersion,
        inputTokens: facts.inputTokens,
        outputTokens: facts.outputTokens,
      },
      traceId,
    });
  }

  /** Every picture of a document was read by a model, so the pages are stored exactly when READING moves to EXTRACTING. Joins the caller's transaction. */
  async readByModel(
    document: DocumentRecord,
    counts: DocumentCounts,
    traceId: string,
    facts: { readonly model: string; readonly promptVersion: string },
  ): Promise<void> {
    await this.audit.record({
      actor: READER,
      action: "document.read-by-model",
      entityType: "Document",
      entityId: document.id,
      summary: "A document was read by a vision model",
      changes: {
        documentId: document.id,
        runNo: document.runNo,
        uploadedById: document.uploadedById,
        pages: counts.pages,
        segments: counts.segments,
        characters: counts.characters,
        model: facts.model,
        promptVersion: facts.promptVersion,
      },
      traceId,
    });
  }

  /**
   * The data rule refused to send a document's text to the AI. The gateway
   * writes its own refusal row; this one says what became of the document.
   * Joins the caller's transaction.
   */
  async aiBlocked(
    document: DocumentRecord,
    code: DocumentReason,
    traceId: string,
  ): Promise<void> {
    await this.audit.record({
      actor: READER,
      action: "document.ai-blocked",
      entityType: "Document",
      entityId: document.id,
      summary: "A document was not sent to the AI, by the data rule",
      changes: {
        documentId: document.id,
        runNo: document.runNo,
        uploadedById: document.uploadedById,
        reasonCode: code,
        outcome: "refused",
      },
      traceId,
    });
  }

  /**
   * A role that may not see prices asked for a document's fields, which carry
   * them. Written every time, as the file route's refusal is. The row names the
   * id the caller asked for.
   */
  async fieldsRefused(
    actor: DocumentActor,
    documentId: string,
    request: DocumentRequest,
  ): Promise<void> {
    await this.writeQuietly(actor, request, {
      action: "document.fields-refused",
      entityType: "Document",
      entityId: documentId,
      summary: `${actor.displayName} was refused the fields of a document`,
      changes: {
        reasonCode: "price_masked",
        outcome: "refused",
        demoSession: actor.demo,
      },
    });
  }

  private async writeQuietly(
    actor: DocumentActor,
    request: DocumentRequest,
    row: {
      action: string;
      entityType: string;
      entityId: string;
      summary: string;
      changes: Record<string, unknown>;
    },
  ): Promise<void> {
    try {
      await this.audit.record({
        actor: actorOf(actor),
        action: row.action,
        entityType: row.entityType,
        entityId: row.entityId,
        summary: row.summary,
        changes: row.changes,
        ip: request.ip,
        traceId: request.traceId,
      });
    } catch (error) {
      this.logger.error(
        {
          traceId: request.traceId,
          // A fixed name from the callers above, never a file name.
          action: row.action,
          errorName: error instanceof Error ? error.name : "NonError",
        },
        "Could not audit a document event",
      );
    }
  }
}
