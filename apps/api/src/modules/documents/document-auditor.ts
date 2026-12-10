import { Inject, Injectable, Logger } from "@nestjs/common";
import type { AuditActor, DocumentRefusal } from "@orderpilot/shared";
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

/**
 * Refusals that cost one look at the bytes and say nothing about a person's
 * intent: a repeat is noise, so one row per person and reason a minute is
 * enough. Every other refusal (active content, encrypted, rate limited) is
 * written each time, as the data rules ask for security refusals.
 */
const SAMPLED: ReadonlySet<DocumentRefusal> = new Set([
  "wrong_type",
  "too_large",
  "empty",
  "not_pdf",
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
          errorName: error instanceof Error ? error.name : "NonError",
        },
        "Could not audit a document upload event",
      );
    }
  }
}
