import { Inject, Injectable, Logger } from "@nestjs/common";
import { AuditService } from "../../audit/audit.service.js";
import type { DocumentActor } from "./document-types.js";

/** Why Spark was not given a document. The model is told none of these apart. */
export type SparkRefusal =
  "price_hidden" | "real_origin" | "not_found" | "out_of_scope";

/**
 * The audit rows of Spark reading a person's own uploads (ADR 0092). Flat
 * scalars: ids, counts and codes. Never a name, a value or a word of the text.
 *
 * The two kinds are written differently on purpose. A READ row is fatal: it
 * is written before anything is returned, and when it cannot be written the
 * error goes back to the tool loop and no data does, so nothing is read that
 * the trail does not show. A REFUSAL row is best effort: the refusal goes back
 * to the model whether or not the row could be written, and the failure is
 * logged, so a database blip never turns a refusal into a read.
 *
 * The key is `reasonCode`, never `reason`: a `reason` is shown masked to
 * everyone but the auditor.
 */
@Injectable()
export class DocumentSparkAuditor {
  private readonly logger = new Logger(DocumentSparkAuditor.name);

  constructor(@Inject(AuditService) private readonly audit: AuditService) {}

  /** One list was shown. The count only: no id, no name. Fatal if it cannot be written. */
  async listed(
    actor: DocumentActor,
    facts: { readonly count: number; readonly traceId: string },
  ): Promise<void> {
    await this.audit.record({
      actor: { kind: "user", userId: actor.userId, role: actor.role },
      action: "spark.document.listed",
      entityType: "User",
      entityId: actor.userId,
      summary: `Spark listed ${actor.displayName}'s uploads`,
      changes: { count: facts.count, demoSession: actor.demo },
      ip: null,
      traceId: facts.traceId,
    });
  }

  /** One document was read for Spark. Fatal if it cannot be written. */
  async read(
    actor: DocumentActor,
    documentId: string,
    facts: {
      readonly page: number | null;
      readonly fieldCount: number;
      readonly characters: number;
      readonly traceId: string;
    },
  ): Promise<void> {
    await this.audit.record({
      actor: { kind: "user", userId: actor.userId, role: actor.role },
      action: "spark.document.read",
      entityType: "Document",
      entityId: documentId,
      summary: `Spark read a document for ${actor.displayName}`,
      changes: {
        documentId,
        page: facts.page ?? 0,
        fieldCount: facts.fieldCount,
        characters: facts.characters,
        demoSession: actor.demo,
      },
      ip: null,
      traceId: facts.traceId,
    });
  }

  /**
   * Spark was given one document's name to offer. Fatal if it cannot be written.
   * It is written before the answer is stored, so it does not say that a button
   * reached the person: the stored answer's `opens` says that.
   */
  async offered(
    actor: DocumentActor,
    documentId: string,
    traceId: string,
  ): Promise<void> {
    await this.audit.record({
      actor: { kind: "user", userId: actor.userId, role: actor.role },
      action: "spark.document.offered",
      entityType: "Document",
      entityId: documentId,
      summary: `Spark was given a document's name to offer to ${actor.displayName}`,
      changes: { documentId, demoSession: actor.demo },
      ip: null,
      traceId,
    });
  }

  /** Spark was not given a document. Written every time, never sampled; a failed write is logged only. */
  async refused(
    actor: DocumentActor,
    documentId: string,
    reasonCode: SparkRefusal,
    traceId: string,
  ): Promise<void> {
    try {
      await this.audit.record({
        actor: { kind: "user", userId: actor.userId, role: actor.role },
        action: "spark.document.refused",
        entityType: "Document",
        entityId: documentId,
        summary: `Spark was refused a document for ${actor.displayName}`,
        changes: { reasonCode, outcome: "refused", demoSession: actor.demo },
        ip: null,
        traceId,
      });
    } catch (error) {
      this.logger.error(
        {
          traceId,
          action: "spark.document.refused",
          errorName: error instanceof Error ? error.name : "NonError",
        },
        "Could not audit a document refusal for Spark",
      );
    }
  }
}
