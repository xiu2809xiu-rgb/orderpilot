import { Inject, Injectable, Logger } from "@nestjs/common";
import { DocumentAuditor } from "./document-auditor.js";
import { DocumentClock } from "./document-clock.js";
import { DocumentQueue } from "./document-queue.js";
import { DocumentRepository } from "./document.repository.js";
import { DocumentTextService } from "./document-text.service.js";
import { Database } from "../../database/database.js";
import {
  READING_LIMIT_MS,
  UPLOADED_GRACE_MS,
} from "./domain/document-lifecycle.js";

/** How many rows of each kind one sweep takes: the next sweep takes the rest. */
const BATCH = 50;

export interface SweepReport {
  readonly requeued: number;
  readonly timedOut: number;
  readonly objectsDeleted: number;
}

/**
 * What mends a read that lost its job or its process (ADR 0076). The queue has
 * no outbox until P-15, so a crash between the commit of a row and the add of
 * its job leaves the row UPLOADED, and a crash during a read leaves it
 * READING. Run at start-up and every minute, in each API that serves requests.
 * Every change is conditional on the row still being where the sweep saw it,
 * so two APIs sweeping at once do no harm.
 */
@Injectable()
export class DocumentSweepService {
  private readonly logger = new Logger(DocumentSweepService.name);

  constructor(
    @Inject(DocumentRepository) private readonly documents: DocumentRepository,
    @Inject(DocumentQueue) private readonly queue: DocumentQueue,
    @Inject(DocumentAuditor) private readonly auditor: DocumentAuditor,
    @Inject(DocumentTextService) private readonly text: DocumentTextService,
    @Inject(DocumentClock) private readonly clock: DocumentClock,
    @Inject(Database) private readonly database: Database,
  ) {}

  async sweep(): Promise<SweepReport> {
    const now = this.clock.now();
    return {
      requeued: await this.requeueLost(now),
      timedOut: await this.timeOutStuck(now),
      objectsDeleted: await this.deleteLeftovers(),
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
          counts: null,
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
}
