import { createHash } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import type { DocumentRefusal } from "@orderpilot/shared";
import { AppConfig } from "../../config/app-config.js";
import { ConflictError } from "../../common/domain-error.js";
import { Database } from "../../database/database.js";
import { DocumentAuditor } from "./document-auditor.js";
import { DocumentClock } from "./document-clock.js";
import { DocumentFilingService } from "./document-filing.service.js";
import { DocumentQueue } from "./document-queue.js";
import { DocumentStore } from "./document-store.js";
import type {
  DocumentActor,
  DocumentRecord,
  DocumentRequest,
} from "./document-types.js";
import {
  DocumentAlreadyStoredError,
  DocumentRepository,
} from "./document.repository.js";
import type { AllowedDocumentType } from "./domain/allowed-types.js";
import { DocumentRefusalError } from "./domain/document-refusal.js";
import { dedupeScopeOf, sessionFamilyOf } from "./domain/document-scope.js";
import { DocumentUploadAllowance } from "./domain/upload-allowance.js";

export interface UploadInput {
  readonly actor: DocumentActor;
  /** The whole body, already read within the limit. Never an HTTP request. */
  readonly bytes: Buffer;
  readonly type: AllowedDocumentType;
  /** The display name, already cleaned. */
  readonly fileName: string;
  /** The person's statement that the file is synthetic demo data. */
  readonly attested: boolean;
  readonly request: DocumentRequest;
}

export interface UploadResult {
  readonly document: DocumentRecord;
  /** True when an unfinished document of this file was already there and nothing was stored. */
  readonly duplicate: boolean;
}

type Stored =
  | { readonly refused: DocumentRefusalError }
  | { readonly document: DocumentRecord };

/**
 * The upload use case (ADR 0075), in the order that spends the least first:
 * check the bytes, return an unfinished duplicate, refuse a person over their
 * limit, write the object, then one transaction that takes the uploader's
 * lock, checks the limit again on the truth, inserts the row and writes the
 * audit row. The object exists before its row, and is deleted again on every
 * path where the row was not stored. After the commit the read job is added.
 * Nothing is sent to any AI.
 */
@Injectable()
export class DocumentUploadService {
  private readonly allowance: DocumentUploadAllowance;

  constructor(
    @Inject(DocumentRepository) private readonly documents: DocumentRepository,
    @Inject(DocumentStore) private readonly store: DocumentStore,
    @Inject(DocumentAuditor) private readonly auditor: DocumentAuditor,
    @Inject(DocumentClock) private readonly clock: DocumentClock,
    @Inject(Database) private readonly database: Database,
    @Inject(DocumentQueue) private readonly queue: DocumentQueue,
    @Inject(DocumentFilingService)
    private readonly filing: DocumentFilingService,
    @Inject(AppConfig) config: AppConfig,
  ) {
    this.allowance = new DocumentUploadAllowance({
      perHour: config.documents.uploadsPerHour,
      perDay: config.documents.uploadsPerDay,
    });
  }

  /** A refusal found while reading the body (wrong type, too large, interrupted): audited like every other. */
  refuseBody(
    actor: DocumentActor,
    code: DocumentRefusal,
    request: DocumentRequest,
  ): Promise<void> {
    return this.auditor.uploadRefused(actor, code, request);
  }

  async upload(input: UploadInput): Promise<UploadResult> {
    const { actor, request } = input;

    const sniffed = input.type.sniffer.sniff(input.bytes);
    if (!sniffed.ok) {
      await this.auditor.uploadRefused(actor, sniffed.code, request, {
        matched: sniffed.matched,
      });
      throw new DocumentRefusalError(sniffed.code);
    }
    const sha256 = createHash("sha256").update(input.bytes).digest("hex");
    const scope = dedupeScopeOf(actor);

    const existing = await this.documents.findUnfinishedByHash(sha256, scope);
    if (existing !== null)
      return this.returnDuplicate(actor, existing, request);

    const now = this.clock.now();
    const full = await this.judgeLimits(scope, now);
    if (full !== null) throw await this.refuseLimit(actor, full, request);

    const key = this.store.newKey(input.type, now);
    await this.store.put(key, input.bytes, input.type);

    let stored: Stored;
    try {
      stored = await this.database.transaction(async (): Promise<Stored> => {
        await this.documents.lockUploader(actor.userId);
        // The limits again, on the truth: a second request of the same person may have raced past the first check.
        const fullNow = await this.judgeLimits(scope, now);
        if (fullNow !== null) {
          return { refused: await this.limitError(fullNow, now, scope) };
        }
        const document = await this.documents.insert({
          fileName: input.fileName,
          byteSize: input.bytes.length,
          sha256,
          objectKey: key,
          attested: input.attested,
          attestedById: input.attested ? actor.userId : null,
          uploadedById: actor.userId,
          sessionFamilyId: sessionFamilyOf(actor),
          dedupeScope: scope,
          createdAt: now,
        });
        // A duplicate answer returns before this transaction and files nothing.
        await this.filing.refresh(document.id);
        await this.auditor.uploaded(actor, document, request);
        return { document };
      });
    } catch (error) {
      await this.store.deleteKeyQuietly(key, request.traceId);
      if (error instanceof DocumentAlreadyStoredError) {
        // Two uploads of one file at the same moment: the table kept the first.
        const winner = await this.documents.findUnfinishedByHash(sha256, scope);
        if (winner === null) {
          throw new ConflictError(
            "The same document was being stored at the same time. Try again.",
          );
        }
        return this.returnDuplicate(actor, winner, request);
      }
      throw error;
    }
    if ("refused" in stored) {
      // The limit can refuse under the lock: the row was not stored, so the object goes.
      await this.store.deleteKeyQuietly(key, request.traceId);
      await this.auditor.uploadRefused(actor, "rate_limited", request, {
        window: stored.refused.window ?? "hour",
      });
      throw stored.refused;
    }
    // After the commit, so a job never runs before its row exists. A job that
    // cannot be added leaves the row UPLOADED, and the sweep adds it again.
    await this.queue.enqueue(
      stored.document.id,
      stored.document.runNo,
      request.traceId,
    );
    return { document: stored.document, duplicate: false };
  }

  private async returnDuplicate(
    actor: DocumentActor,
    existing: DocumentRecord,
    request: DocumentRequest,
  ): Promise<UploadResult> {
    await this.auditor.duplicateReturned(actor, existing, request);
    return { document: existing, duplicate: true };
  }

  /** The full window, or null when the scope may upload one more. */
  private async judgeLimits(
    scope: string,
    now: Date,
  ): Promise<"hour" | "day" | null> {
    const [lastHour, lastDay] = await Promise.all([
      this.documents.countSince(scope, this.allowance.hourStart(now)),
      this.documents.countSince(scope, this.allowance.dayStart(now)),
    ]);
    const judged = this.allowance.judge({ lastHour, lastDay });
    return judged.ok ? null : judged.window;
  }

  /** The refusal of a full window, with the seconds until it opens. */
  private async limitError(
    window: "hour" | "day",
    now: Date,
    scope: string,
  ): Promise<DocumentRefusalError> {
    const since =
      window === "hour"
        ? this.allowance.hourStart(now)
        : this.allowance.dayStart(now);
    const oldest = await this.documents.oldestSince(scope, since);
    const seconds =
      oldest === null
        ? null
        : this.allowance.retryAfterSeconds(window, oldest, now);
    return new DocumentRefusalError("rate_limited", seconds, window);
  }

  private async refuseLimit(
    actor: DocumentActor,
    window: "hour" | "day",
    request: DocumentRequest,
  ): Promise<DocumentRefusalError> {
    const error = await this.limitError(
      window,
      this.clock.now(),
      dedupeScopeOf(actor),
    );
    await this.auditor.uploadRefused(actor, "rate_limited", request, {
      window,
    });
    return error;
  }
}
