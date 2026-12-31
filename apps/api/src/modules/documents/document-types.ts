import type {
  ClassifiedDocumentType,
  DocumentCounts,
  DocumentDeleteReason,
  DocumentReason,
  DocumentFieldCertainty,
  DocumentOrderLink,
  DocumentStatus,
  DocumentTypeEvidence,
  DocumentTypeReason,
  ReadableDocumentType,
  Role,
} from "@orderpilot/shared";
import type { ScopeActor } from "./domain/document-scope.js";

/** What a list row is made of: a few columns of the document and what is filed about it, no content. */
export interface DocumentListRecord {
  readonly id: string;
  readonly fileName: string;
  readonly byteSize: number;
  readonly objectKey: string;
  readonly status: DocumentStatus;
  readonly createdAt: Date;
  readonly uploadedById: string;
  /** Null only for a document whose filing was never written, which `documents:refile` mends. */
  readonly filing: FiledFacts | null;
}

/** What the cabinet shows of a filing (ADR 0109): never the search text or a key. */
export interface FiledFacts {
  readonly docType: ClassifiedDocumentType | null;
  readonly typeDecided: boolean;
  readonly companyName: string | null;
  readonly customerNo: string | null;
  readonly poNo: string | null;
  readonly documentNo: string | null;
  /** YYYY-MM-DD. */
  readonly documentDate: string | null;
  /** With two decimals. Unmasked: whoever answers with it masks it. */
  readonly amount: string | null;
  readonly currency: string | null;
  readonly valuesConfirmed: boolean;
  readonly orderNo: string | null;
  readonly orderLink: DocumentOrderLink | null;
}

/**
 * What reading the type of a document found, as it is read back (A-1, ADR
 * 0095). Never text of the document: only where the cited words are printed.
 * The reader's answer and the person's decision sit side by side.
 */
export interface StoredClassification {
  readonly runNo: number;
  readonly mock: boolean;
  readonly model: string;
  readonly promptVersion: string;
  /** What the reader said. A decision never overwrites it. */
  readonly type: ClassifiedDocumentType;
  readonly certainty: DocumentFieldCertainty;
  readonly confidence: number;
  /** The known reasons only: see `unknownReasons`. */
  readonly reasons: readonly DocumentTypeReason[];
  /**
   * True when a stored reason is not one this build knows. It counts as the
   * worst case (the type must be chosen, and a PO draft does not go on), so a
   * renamed code can never let a hidden-text type through.
   */
  readonly unknownReasons: boolean;
  readonly evidence: DocumentTypeEvidence;
  readonly segmentIds: readonly string[];
  readonly page: number | null;
  readonly box: readonly [number, number, number, number] | null;
  readonly createdAt: Date;
  /** The person's decision: all three are null while the type is a draft. */
  readonly decidedType: ClassifiedDocumentType | null;
  readonly decidedById: string | null;
  readonly decidedAt: Date | null;
}

/** What a new classification is made of: the reader's answer, never a decision. */
export type NewClassification = Pick<
  StoredClassification,
  | "runNo"
  | "mock"
  | "model"
  | "promptVersion"
  | "type"
  | "certainty"
  | "confidence"
  | "evidence"
  | "segmentIds"
  | "page"
  | "box"
> & { readonly reasons: readonly DocumentTypeReason[] };

/** A stored document as the services see it. Never the bytes: those live in the object store. */
export interface DocumentRecord {
  readonly id: string;
  readonly fileName: string;
  readonly byteSize: number;
  readonly sha256: string;
  readonly objectKey: string;
  readonly status: DocumentStatus;
  readonly attested: boolean;
  readonly attestedById: string | null;
  readonly uploadedById: string;
  readonly sessionFamilyId: string | null;
  readonly dedupeScope: string;
  readonly createdAt: Date;
  readonly version: number;
  readonly reasonCode: DocumentReason | null;
  /** The trace id of the run that ended it, quoted by a person who reports it. */
  readonly traceId: string | null;
  /** Which run of the read job this is, from 1. */
  readonly runNo: number;
  readonly retryCount: number;
  readonly readStartedAt: Date | null;
  readonly readFinishedAt: Date | null;
  /** When the fields job claimed the current run, and when the run ended. The read times are never touched by them. */
  readonly fieldsStartedAt: Date | null;
  readonly fieldsFinishedAt: Date | null;
  /** Set once the pages are stored, and never cleared after that. */
  readonly counts: DocumentCounts | null;
  readonly objectDeletedAt: Date | null;
  /**
   * The vision job (ADR 0085): queued when the read finds pictures to show a
   * model, claimed by the job, ended with the run. Pages is how many pictures
   * the run shows, and pagesRead how many are stored so far.
   */
  readonly visionQueuedAt: Date | null;
  readonly visionStartedAt: Date | null;
  readonly visionFinishedAt: Date | null;
  readonly visionPages: number | null;
  readonly visionPagesRead: number;
  readonly updatedAt: Date;
  /** Set with the status CONFIRMED, by the person who confirmed; cleared by reopening. */
  readonly confirmedAt: Date | null;
  readonly confirmedById: string | null;
  /** The order made from this document (P-55), null until there is one. While set, Reopen and delete are refused. */
  readonly orderNo: string | null;
  /** Set with the status DELETED (ADR 0090): when, by whom (null for retention) and why. */
  readonly deletedAt: Date | null;
  readonly deletedById: string | null;
  readonly deleteReasonCode: DocumentDeleteReason | null;
  /** The type the reader found, once it was read. Null for a document read before A-1 (ADR 0095). */
  readonly classification: StoredClassification | null;
  /** The type whose reader read the stored fields, whatever type is decided after it. Null while none are stored. */
  readonly readAs: ReadableDocumentType | null;
}

/** What a new row is made of. The status starts as UPLOADED. */
export interface NewDocument {
  readonly fileName: string;
  readonly byteSize: number;
  readonly sha256: string;
  readonly objectKey: string;
  readonly attested: boolean;
  readonly attestedById: string | null;
  readonly uploadedById: string;
  readonly sessionFamilyId: string | null;
  readonly dedupeScope: string;
  readonly createdAt: Date;
}

/** The signed-in person behind a document request. */
export interface DocumentActor extends ScopeActor {
  readonly role: Role;
  readonly displayName: string;
}

/** Where a request came from, for the audit row. */
export interface DocumentRequest {
  readonly ip: string | null;
  readonly traceId: string;
}
