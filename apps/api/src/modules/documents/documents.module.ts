import { Module } from "@nestjs/common";
import { AuditModule } from "../../audit/audit.module.js";
import { AppConfig } from "../../config/app-config.js";
import { QueueModule } from "../../queue/queue.module.js";
import { DocumentAuditor } from "./document-auditor.js";
import { DocumentClock, SystemDocumentClock } from "./document-clock.js";
import { DocumentFileService } from "./document-file.service.js";
import { DocumentQueue } from "./document-queue.js";
import { DocumentReadService } from "./document-read.service.js";
import { DocumentRetryService } from "./document-retry.service.js";
import { DocumentStore } from "./document-store.js";
import { DocumentSweepService } from "./document-sweep.service.js";
import { DocumentTextJob } from "./document-text.job.js";
import { DocumentTextService } from "./document-text.service.js";
import { DocumentUploadService } from "./document-upload.service.js";
import { DocumentRepository } from "./document.repository.js";
import { DocumentsController } from "./documents.controller.js";
import { PdfReaderProcess } from "./reader/pdf-reader-process.js";
import { SheetReaderProcess } from "./reader/sheet-reader-process.js";

/**
 * Area 1, document AI and integration: a person's own document, uploaded and
 * stored (P-18, step 1, ADR 0075) and then read for its text and the position
 * of every piece (step 2, ADR 0076). Storage, the database, Redis and the queue
 * are global modules; the guards are the app's. Nothing here classifies a
 * document or sends it to an AI.
 */
@Module({
  imports: [AuditModule, QueueModule],
  controllers: [DocumentsController],
  providers: [
    { provide: DocumentClock, useClass: SystemDocumentClock },
    DocumentRepository,
    DocumentAuditor,
    DocumentStore,
    DocumentUploadService,
    DocumentReadService,
    DocumentFileService,
    DocumentRetryService,
    DocumentQueue,
    DocumentTextService,
    DocumentSweepService,
    DocumentTextJob,
    {
      // The one reader of the API process: one child at a time.
      provide: PdfReaderProcess,
      inject: [AppConfig],
      useFactory: (config: AppConfig) =>
        new PdfReaderProcess(config.documents.read),
    },
    {
      // The one spreadsheet reader: one child at a time, with its own queue of reads.
      provide: SheetReaderProcess,
      inject: [AppConfig],
      useFactory: (config: AppConfig) =>
        new SheetReaderProcess(config.documents.read),
    },
  ],
})
export class DocumentsModule {}
