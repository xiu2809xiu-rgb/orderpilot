import { Module } from "@nestjs/common";
import { AuditModule } from "../../audit/audit.module.js";
import { DocumentAuditor } from "./document-auditor.js";
import { DocumentClock, SystemDocumentClock } from "./document-clock.js";
import { DocumentReadService } from "./document-read.service.js";
import { DocumentStore } from "./document-store.js";
import { DocumentUploadService } from "./document-upload.service.js";
import { DocumentRepository } from "./document.repository.js";
import { DocumentsController } from "./documents.controller.js";

/**
 * Area 1, document AI and integration: a person's own document, uploaded and
 * stored (P-18, step 1, ADR 0075). Storage, the database and Redis are global
 * modules; the guards are the app's. Nothing here reads a document or sends
 * it to an AI.
 */
@Module({
  imports: [AuditModule],
  controllers: [DocumentsController],
  providers: [
    { provide: DocumentClock, useClass: SystemDocumentClock },
    DocumentRepository,
    DocumentAuditor,
    DocumentStore,
    DocumentUploadService,
    DocumentReadService,
  ],
})
export class DocumentsModule {}
