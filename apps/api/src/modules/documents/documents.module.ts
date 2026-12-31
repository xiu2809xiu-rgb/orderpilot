import { Inject, Module, type OnModuleInit } from "@nestjs/common";
import { AuditModule } from "../../audit/audit.module.js";
import { AppConfig } from "../../config/app-config.js";
import { QueueModule } from "../../queue/queue.module.js";
import { UsersModule } from "../../users/users.module.js";
import { AiModule } from "../ai/ai.module.js";
import { MockScriptRegistry } from "../ai/providers/mock-scripts.js";
import { GovernanceModule } from "../governance/governance.module.js";
import { MasterDataModule } from "../master-data/master-data.module.js";
import { DocumentAuditor } from "./document-auditor.js";
import { DocumentCabinetRepository } from "./document-cabinet.repository.js";
import { DocumentCabinetService } from "./document-cabinet.service.js";
import { DocumentClock, SystemDocumentClock } from "./document-clock.js";
import { DocumentCloseRepository } from "./document-close.repository.js";
import { DocumentDeleteAuditor } from "./document-delete-auditor.js";
import { DocumentEraseService } from "./document-erase.service.js";
import { DocumentEvents } from "./document-events.js";
import { DocumentFieldsJob } from "./document-fields.job.js";
import { DocumentFieldsReadService } from "./document-fields-read.service.js";
import { DocumentFieldsReviewService } from "./document-fields-review.service.js";
import { DocumentFieldsService } from "./document-fields.service.js";
import { DocumentFileService } from "./document-file.service.js";
import { DocumentOrderSource } from "./document-order-source.service.js";
import { DocumentPackRepository } from "./document-pack.repository.js";
import { DocumentPackService } from "./document-pack.service.js";
import { DocumentPayeeAuditor } from "./document-payee-auditor.js";
import { DocumentPayeeController } from "./document-payee.controller.js";
import { DocumentPayeeRepository } from "./document-payee.repository.js";
import { DocumentPayeeService } from "./document-payee.service.js";
import { DocumentQueue } from "./document-queue.js";
import { DocumentReadService } from "./document-read.service.js";
import { DocumentReviewAuditor } from "./document-review-auditor.js";
import { DocumentReviewRunner } from "./document-review-runner.js";
import { DocumentRetryService } from "./document-retry.service.js";
import { DocumentSparkAuditor } from "./document-spark-auditor.js";
import { DocumentSparkReadService } from "./document-spark-read.service.js";
import { DocumentFieldsReader } from "./document-fields-reader.js";
import { DocumentTypeReader } from "./document-type-reader.js";
import { DocumentStore } from "./document-store.js";
import { DocumentSweepService } from "./document-sweep.service.js";
import { DocumentTextJob } from "./document-text.job.js";
import { DocumentTextService } from "./document-text.service.js";
import { DocumentVisionJob } from "./document-vision.job.js";
import {
  DocumentVisionService,
  pictureCapsOf,
} from "./document-vision.service.js";
import { DocumentUploadService } from "./document-upload.service.js";
import { DocumentFilingRepository } from "./document-filing.repository.js";
import { DocumentFilingService } from "./document-filing.service.js";
import { DocumentRepository } from "./document.repository.js";
import { CLASSIFY_DOCUMENT_FEATURE } from "./domain/extraction/classify-prompt.js";
import { EXTRACT_INVOICE_FEATURE } from "./domain/extraction/invoice-prompt.js";
import { EXTRACT_PACKING_LIST_FEATURE } from "./domain/extraction/packing-list-prompt.js";
import { EXTRACT_PI_FEATURE } from "./domain/extraction/pi-prompt.js";
import { EXTRACT_PO_FEATURE } from "./domain/extraction/po-prompt.js";
import { classifyMockScript } from "./classify-mock-script.js";
import { DocumentsController } from "./documents.controller.js";
import {
  invoiceRuleMockScript,
  packingListRuleMockScript,
  piRuleMockScript,
} from "./field-rule-mock-scripts.js";
import { poRuleMockScript } from "./po-rule-mock-script.js";
import { PageImageProcess } from "./reader/page-image-process.js";
import { PdfReaderProcess } from "./reader/pdf-reader-process.js";
import { SheetReaderProcess } from "./reader/sheet-reader-process.js";

/**
 * Area 1, document AI and integration: a person's own document, uploaded and
 * stored (P-18, step 1, ADR 0075) and then read for its text and the position
 * of every piece (step 2, ADR 0076), and then its fields are read through the AI
 * gateway by a second job (step 5, ADR 0079). That job first asks what kind of
 * document it is (A-1, ADR 0095) and then reads the fields of the type a
 * person decided, or of a clear customer PO draft (A-2, ADR 0096). Who a
 * proforma invoice asks to be paid is read by rule and decided by a person, and
 * a vendor's bank details go to area 4's control (#633, ADR 0113). Storage,
 * the database, Redis and the queue are global modules; the guards are the
 * app's. The module registers the Mock AI's rules for reading the type of a
 * document and the fields of each type read, which the gateway runs when the
 * fields job asks.
 */
@Module({
  imports: [
    AuditModule,
    QueueModule,
    AiModule,
    GovernanceModule,
    MasterDataModule,
    // The cabinet says the role of the person who stored a document.
    UsersModule,
  ],
  controllers: [DocumentsController, DocumentPayeeController],
  providers: [
    { provide: DocumentClock, useClass: SystemDocumentClock },
    DocumentRepository,
    DocumentFilingRepository,
    DocumentFilingService,
    DocumentCabinetRepository,
    DocumentCloseRepository,
    DocumentCabinetService,
    DocumentAuditor,
    DocumentReviewAuditor,
    DocumentDeleteAuditor,
    DocumentEraseService,
    DocumentEvents,
    DocumentStore,
    DocumentUploadService,
    DocumentReadService,
    DocumentFileService,
    DocumentPackRepository,
    DocumentPackService,
    DocumentFieldsReadService,
    DocumentSparkAuditor,
    DocumentSparkReadService,
    DocumentOrderSource,
    DocumentReviewRunner,
    DocumentPayeeRepository,
    DocumentPayeeAuditor,
    DocumentPayeeService,
    DocumentFieldsReviewService,
    DocumentRetryService,
    DocumentQueue,
    DocumentTextService,
    DocumentSweepService,
    DocumentTextJob,
    DocumentTypeReader,
    DocumentFieldsReader,
    DocumentFieldsService,
    DocumentFieldsJob,
    DocumentVisionService,
    DocumentVisionJob,
    {
      // The one picture turner: one child at a time. Sized for the vision
      // model's tier, so that the boxes it returns are pixels of what is sent.
      provide: PageImageProcess,
      inject: [AppConfig],
      useFactory: (config: AppConfig) =>
        new PageImageProcess({
          ...pictureCapsOf(
            config.documents.vision,
            config.ai.visionModel ?? config.ai.model ?? "",
          ),
          timeoutMs: config.documents.vision.renderTimeoutMs,
          heapMb: config.documents.vision.heapMb,
          // A page of a PDF is opened under the reader's own limits.
          pdf: {
            maxPages: config.documents.read.maxPages,
            maxStreamBytes: config.documents.read.maxStreamBytes,
            maxUnpackedBytes: config.documents.read.maxUnpackedBytes,
            maxImagePixels: config.documents.read.maxImagePixels,
          },
        }),
    },
    {
      // The one reader of the process: one child at a time.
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
  // Spark reads a person's own uploads through DocumentSparkReadService, and the orders module
  // reads a confirmed PO and links an order to it through DocumentOrderSource: nothing else of the module.
  // An audit pack takes the papers of its scope through DocumentPackService.
  exports: [DocumentSparkReadService, DocumentOrderSource, DocumentPackService],
})
export class DocumentsModule implements OnModuleInit {
  constructor(
    @Inject(MockScriptRegistry) private readonly scripts: MockScriptRegistry,
  ) {}

  /** The Mock AI's answers for reading the fields of each readable type and for telling a type, registered here as AiModule documents. */
  onModuleInit(): void {
    this.scripts.register(EXTRACT_PO_FEATURE, poRuleMockScript);
    this.scripts.register(CLASSIFY_DOCUMENT_FEATURE, classifyMockScript);
    this.scripts.register(
      EXTRACT_PACKING_LIST_FEATURE,
      packingListRuleMockScript,
    );
    this.scripts.register(EXTRACT_PI_FEATURE, piRuleMockScript);
    this.scripts.register(EXTRACT_INVOICE_FEATURE, invoiceRuleMockScript);
  }
}
