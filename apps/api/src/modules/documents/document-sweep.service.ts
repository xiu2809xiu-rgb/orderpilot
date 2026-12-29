import { Inject, Injectable, Logger } from "@nestjs/common";
import { AppConfig } from "../../config/app-config.js";
import { DocumentAuditor } from "./document-auditor.js";
import { DocumentClock } from "./document-clock.js";
import { DocumentQueue } from "./document-queue.js";
import { DocumentEraseService } from "./document-erase.service.js";
import { DocumentRepository } from "./document.repository.js";
import { DocumentTextService } from "./document-text.service.js";
import { Database } from "../../database/database.js";
import {
  EXTRACTING_GRACE_MS,
  fieldsJobIdOf,
  FIELDS_CALLS_PER_RUN,
  fieldsRunLimitMs,
  READING_LIMIT_MS,
  UPLOADED_GRACE_MS,
  VISION_GRACE_MS,
  visionJobIdOf,
  visionRunLimitMs,
} from "./domain/document-lifecycle.js";
import { DocumentRetention } from "./domain/document-retention.js";
import { DocumentUploadAllowance } from "./domain/upload-allowance.js";

/** How many rows of each kind one sweep takes: the next sweep takes the rest. */
const BATCH = 50;

export interface SweepReport {
  readonly requeued: number;
  readonly timedOut: number;
  /** Rows EXTRACTING that no job had claimed, given a new run and a new job. */
  readonly fieldsRequeued: number;
  /** Rows EXTRACTING whose claimed run passed its limit, failed as timed out. */
  readonly fieldsTimedOut: number;
  /** Rows READING as a vision run that no job had claimed, given a new run and a new job. */
  readonly visionRequeued: number;
  /** Rows READING as a vision run whose claimed run passed its limit, failed as timed out. */
  readonly visionTimedOut: number;
  readonly objectsDeleted: number;
  /** Uploads removed because they were kept long enough (ADR 0090). */
  readonly purged: number;
  /** Deleted uploads whose stored file was removed on this try, after an earlier one failed. */
  readonly deletedObjectsRetried: number;
  /** Tombstones removed once the upload limits no longer count them. */
  readonly tombstonesRemoved: number;
}

/**
 * What mends a read that lost its job or its process (ADR 0076). A job is
 * added after the commit, so a crash between the commit of a row and the add
 * of its job leaves the row UPLOADED, and a crash during a read leaves it
 * READING. A crash between the commit that stores the pages and the add of the
 * fields job leaves the row EXTRACTING and unclaimed, and a crash during the
 * model call leaves it claimed. Each process that runs the jobs runs it, and
 * `QueueConsumer` says when. Every change is conditional on the row still being
 * where the sweep saw it, so two of them sweeping at once do no harm.
 */
@Injectable()
export class DocumentSweepService {
  private readonly logger = new Logger(DocumentSweepService.name);
  private readonly retention: DocumentRetention;
  private readonly allowance: DocumentUploadAllowance;

  constructor(
    @Inject(DocumentRepository) private readonly documents: DocumentRepository,
    @Inject(DocumentQueue) private readonly queue: DocumentQueue,
    @Inject(DocumentAuditor) private readonly auditor: DocumentAuditor,
    @Inject(DocumentTextService) private readonly text: DocumentTextService,
    @Inject(DocumentClock) private readonly clock: DocumentClock,
    @Inject(Database) private readonly database: Database,
    @Inject(AppConfig) private readonly config: AppConfig,
    @Inject(DocumentEraseService) private readonly erase: DocumentEraseService,
  ) {
    this.retention = new DocumentRetention({
      attested: config.documents.retentionDays,
      notAttested: config.documents.realRetentionDays,
    });
    this.allowance = new DocumentUploadAllowance({
      perHour: config.documents.uploadsPerHour,
      perDay: config.documents.uploadsPerDay,
    });
  }

  async sweep(): Promise<SweepReport> {
    const now = this.clock.now();
    return {
      requeued: await this.requeueLost(now),
      timedOut: await this.timeOutStuck(now),
      fieldsRequeued: await this.requeueLostFields(now),
      fieldsTimedOut: await this.timeOutFields(now),
      visionRequeued: await this.requeueLostVision(now),
      visionTimedOut: await this.timeOutVision(now),
      objectsDeleted: await this.deleteLeftovers(),
      purged: await this.purgeExpired(now),
      deletedObjectsRetried: await this.retryDeletedObjects(),
      tombstonesRemoved: await this.removeTombstones(now),
    };
  }

  /** A row still UPLOADED after the grace gets a new run, and with it a job id that is free. */
  private async requeueLost(now: Date): Promise<number> {
    const rows = await this.documents.uploadedSince(
      new Date(now.getTime() - UPLOADED_GRACE_MS),
      BATCH,
    );
    let requeued = 0;
    for (const row of rows) {
      const runNo = await this.documents.bumpRun(row.id, row.runNo);
      if (runNo === null) continue;
      await this.queue.enqueue(
        row.id,
        runNo,
        `sweep-${row.id}-r${String(runNo)}`,
      );
      requeued += 1;
    }
    return requeued;
  }

  /** A row still READING after the limit lost its process: failed as timed out, so its uploader may try again. */
  private async timeOutStuck(now: Date): Promise<number> {
    const rows = await this.documents.readingSince(
      new Date(now.getTime() - READING_LIMIT_MS),
      BATCH,
    );
    let timedOut = 0;
    for (const row of rows) {
      const document = await this.documents.findById(row.id);
      if (document === null) continue;
      const traceId = `sweep-${row.id}-r${String(row.runNo)}`;
      const ended = await this.database.transaction(async () => {
        const done = await this.documents.endRun(row.id, row.runNo, {
          status: "FAILED",
          reasonCode: "timed_out",
          traceId,
          now,
        });
        if (done) await this.auditor.readFailed(document, "timed_out", traceId);
        return done;
      });
      if (ended) timedOut += 1;
    }
    return timedOut;
  }

  /** A row EXTRACTING that nobody claimed after the grace gets a new run, and with it a job id that is free. */
  private async requeueLostFields(now: Date): Promise<number> {
    const rows = await this.documents.extractingUnclaimedSince(
      new Date(now.getTime() - EXTRACTING_GRACE_MS),
      BATCH,
    );
    let requeued = 0;
    for (const row of rows) {
      const runNo = await this.documents.bumpFieldsRun(row.id, row.runNo);
      if (runNo === null) continue;
      await this.queue.enqueueFields(
        row.id,
        runNo,
        `sweep-${fieldsJobIdOf(row.id, runNo)}`,
      );
      requeued += 1;
    }
    return requeued;
  }

  /**
   * A claimed run past its limit lost its process: failed as timed out, so its
   * uploader may try again. The limit comes from the AI settings, so a longer
   * AI_TIMEOUT_MS lengthens it.
   */
  private async timeOutFields(now: Date): Promise<number> {
    const limit = fieldsRunLimitMs(this.config.ai, FIELDS_CALLS_PER_RUN);
    const rows = await this.documents.extractingClaimedSince(
      new Date(now.getTime() - limit),
      BATCH,
    );
    let timedOut = 0;
    for (const row of rows) {
      const document = await this.documents.findById(row.id);
      if (document === null) continue;
      const traceId = `sweep-${fieldsJobIdOf(row.id, row.runNo)}`;
      const ended = await this.database.transaction(async () => {
        const done = await this.documents.endFields(row.id, row.runNo, {
          status: "FAILED",
          reasonCode: "ai_timed_out",
          traceId,
          now,
        });
        if (done) {
          await this.auditor.readFailed(document, "ai_timed_out", traceId);
        }
        return done;
      });
      if (ended) timedOut += 1;
    }
    return timedOut;
  }

  /** A vision run that nobody claimed after the grace gets a new run, and with it a job id that is free. */
  private async requeueLostVision(now: Date): Promise<number> {
    const rows = await this.documents.visionUnclaimedSince(
      new Date(now.getTime() - VISION_GRACE_MS),
      BATCH,
    );
    let requeued = 0;
    for (const row of rows) {
      const runNo = await this.documents.bumpVisionRun(row.id, row.runNo, now);
      if (runNo === null) continue;
      await this.queue.enqueueVision(
        row.id,
        runNo,
        `sweep-${visionJobIdOf(row.id, runNo)}`,
      );
      requeued += 1;
    }
    return requeued;
  }

  /**
   * A claimed vision run past its limit lost its process: failed as timed out,
   * so its uploader may try again, and the pages it stored stay for the retry.
   * The limit comes from the AI settings and the run's own page count (the most
   * a run may have, while the count is not known), so a one-page picture does
   * not hold its uploader back for the time six pages could take.
   */
  private async timeOutVision(now: Date): Promise<number> {
    const { ai, documents } = this.config;
    const limitOf = (pages: number | null): number =>
      visionRunLimitMs(ai, pages ?? documents.vision.maxPages);
    // The shortest limit is one page's: the rows are then cut to their own.
    const rows = await this.documents.visionClaimedSince(
      new Date(now.getTime() - limitOf(1)),
      BATCH,
    );
    let timedOut = 0;
    for (const row of rows) {
      if (
        row.visionStartedAt === null ||
        row.visionStartedAt.getTime() >=
          now.getTime() - limitOf(row.visionPages)
      ) {
        continue;
      }
      const document = await this.documents.findById(row.id);
      if (document === null) continue;
      const traceId = `sweep-${visionJobIdOf(row.id, row.runNo)}`;
      const ended = await this.database.transaction(async () => {
        const done = await this.documents.endRun(row.id, row.runNo, {
          status: "FAILED",
          reasonCode: "ai_timed_out",
          traceId,
          now,
        });
        if (done) {
          await this.auditor.readFailed(document, "ai_timed_out", traceId);
        }
        return done;
      });
      if (ended) timedOut += 1;
    }
    return timedOut;
  }

  /** A refused document whose object is still stored: the deletion is tried again. */
  private async deleteLeftovers(): Promise<number> {
    const rows = await this.documents.refusedWithObject(BATCH);
    let deleted = 0;
    for (const row of rows) {
      const document = await this.documents.findById(row.id);
      if (document === null) continue;
      if (await this.text.deleteObject(document, `sweep-${row.id}`)) {
        deleted += 1;
      } else {
        this.logger.error(
          { documentId: row.id },
          "The object of a refused document could not be deleted",
        );
      }
    }
    return deleted;
  }
  /**
   * An upload that is not confirmed and was stored longer ago than its kind is
   * kept (ADR 0090) is erased by the same service a person's delete uses, as
   * the system. One that was confirmed since, or deleted already, is skipped,
   * and an error on one row never stops the rest of the batch.
   */
  private async purgeExpired(now: Date): Promise<number> {
    const due = await this.documents.expiredForRetention(
      this.retention.cutoffs(now),
      BATCH,
    );
    let purged = 0;
    for (const row of due) {
      try {
        if (
          (await this.erase.purge(row.id, `sweep-retention-${row.id}`)) ===
          "erased"
        ) {
          purged += 1;
        }
      } catch (error) {
        this.logger.error(
          {
            documentId: row.id,
            errorName: error instanceof Error ? error.name : "NonError",
          },
          "An upload due for removal could not be removed",
        );
      }
    }
    return purged;
  }

  /** A deleted upload whose stored file is still there: its removal is tried again. */
  private async retryDeletedObjects(): Promise<number> {
    const rows = await this.documents.deletedWithObject(BATCH);
    let removed = 0;
    for (const row of rows) {
      if (await this.erase.finishObject(row.id, `sweep-${row.id}`)) {
        removed += 1;
      }
    }
    return removed;
  }

  /**
   * A tombstone lives only as long as the upload limits look back, so deleting
   * cannot be used to get round them. Its file must be gone first.
   */
  private removeTombstones(now: Date): Promise<number> {
    return this.documents.removeTombstones(this.allowance.dayStart(now), BATCH);
  }
}
