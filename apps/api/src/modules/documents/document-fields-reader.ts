import { Inject, Injectable } from "@nestjs/common";
import type {
  DocumentExtractionWarning,
  PayeeIssuer,
  ReadableDocumentType,
} from "@orderpilot/shared";
import { AppConfig } from "../../config/app-config.js";
import { LlmGateway } from "../ai/llm-gateway.js";
import type { DocumentRecord } from "./document-types.js";
import { documentOriginOf } from "./domain/document-origin.js";
import { sensitivityOf } from "./domain/document-sensitivity.js";
import type {
  ExtractedField,
  FieldsOutcome,
} from "./domain/extraction/fields-assembler.js";
import {
  EXTRACT_INVOICE_FEATURE,
  EXTRACT_INVOICE_PROMPT_VERSION,
  invoiceExtractionCall,
} from "./domain/extraction/invoice-prompt.js";
import { InvoiceExtractionAssembler } from "./domain/extraction/invoice-extraction.js";
import { invoiceAnswerFromWire } from "./domain/extraction/invoice-wire-schema.js";
import {
  EXTRACT_PI_FEATURE,
  EXTRACT_PI_PROMPT_VERSION,
  piExtractionCall,
} from "./domain/extraction/pi-prompt.js";
import { PiExtractionAssembler } from "./domain/extraction/pi-extraction.js";
import { piAnswerFromWire } from "./domain/extraction/pi-wire-schema.js";
import {
  EXTRACT_PACKING_LIST_FEATURE,
  EXTRACT_PACKING_LIST_PROMPT_VERSION,
  packingListExtractionCall,
} from "./domain/extraction/packing-list-prompt.js";
import { PackingListExtractionAssembler } from "./domain/extraction/packing-list-extraction.js";
import { packingListAnswerFromWire } from "./domain/extraction/packing-list-wire-schema.js";
import { PoExtractionAssembler } from "./domain/extraction/po-extraction.js";
import {
  EXTRACT_PO_FEATURE,
  EXTRACT_PO_PROMPT_VERSION,
  poExtractionCall,
} from "./domain/extraction/po-prompt.js";
import { poAnswerFromWire } from "./domain/extraction/po-wire-schema.js";
import type { ReadPage } from "./domain/extraction/segment-index.js";
import { PayeeRules } from "./domain/payee/payee-rules.js";
import { PaymentBoxReader } from "./domain/payee/payment-box-reader.js";

/** What the field call came to: the assembled fields, and who answered. */
export type FieldsRead =
  | {
      readonly ok: true;
      readonly readAs: ReadableDocumentType;
      readonly mock: boolean;
      readonly model: string;
      readonly promptVersion: string;
      readonly fields: readonly ExtractedField[];
      readonly lines: number;
      readonly warnings: readonly DocumentExtractionWarning[];
    }
  /** The answer holds more lines than the type's set allows. */
  | { readonly ok: false };

/** One reader: the call for one type, and what turns its answer into fields. */
type TypeReader = (
  document: DocumentRecord,
  renderedText: string,
  pages: readonly ReadPage[],
  traceId: string,
) => Promise<FieldsRead>;

/**
 * The second of the two model calls of a fields run (A-2, ADR 0096): the
 * fields of the type a person decided, or of a clear customer PO draft. One
 * private method for each type that has a reader, so a type that is read now
 * and has none fails loudly instead of being read with another type's call.
 * It keeps `DocumentFieldsService` about the run, as `DocumentTypeReader` does
 * for the type call. The call is outside any transaction.
 *
 * The origin is the server's own rule, never the request's: a real document
 * is refused by area 4's policy here, before any of it is sent. The meta is
 * the same for every type: confidential, no actor, and no tools, because a
 * call with no person behind it may not have any.
 */
@Injectable()
export class DocumentFieldsReader {
  private readonly po = new PoExtractionAssembler();
  private readonly packingList = new PackingListExtractionAssembler();
  private readonly pi = new PiExtractionAssembler();
  private readonly invoice = new InvoiceExtractionAssembler();
  private readonly paymentBox = new PaymentBoxReader();
  private readonly payees = new PayeeRules();
  private readonly readers: Readonly<
    Partial<Record<ReadableDocumentType, TypeReader>>
  > = {
    CUSTOMER_PO: (document, text, pages, traceId) =>
      this.readPo(document, text, pages, traceId),
    PACKING_LIST: (document, text, pages, traceId) =>
      this.readPackingList(document, text, pages, traceId),
    PROFORMA_INVOICE: (document, text, pages, traceId) =>
      this.readPi(document, text, pages, traceId),
    SALES_INVOICE: (document, text, pages, traceId) =>
      this.readInvoice(document, text, pages, traceId),
  };

  constructor(
    @Inject(LlmGateway) private readonly gateway: LlmGateway,
    @Inject(AppConfig) private readonly config: AppConfig,
  ) {}

  /** Whether a reader exists for the type. Every type read now must have one. */
  reads(type: ReadableDocumentType): boolean {
    return this.readers[type] !== undefined;
  }

  /** Throws what the gateway throws: a refusal, the daily limit, an invalid answer or a provider failure. */
  read(
    document: DocumentRecord,
    readAs: ReadableDocumentType,
    renderedText: string,
    pages: readonly ReadPage[],
    traceId: string,
  ): Promise<FieldsRead> {
    const reader = this.readers[readAs];
    if (reader === undefined) {
      throw new RangeError(`No reader for ${readAs}.`);
    }
    return reader(document, renderedText, pages, traceId);
  }

  private meta(
    document: DocumentRecord,
    readAs: ReadableDocumentType,
    traceId: string,
    feature: string,
    promptVersion: string,
  ) {
    return {
      feature,
      promptVersion,
      classification: sensitivityOf(readAs),
      origin: documentOriginOf(this.config.dataOrigin, document.attested),
      actor: null,
      traceId,
      documentId: document.id,
    };
  }

  private async readPo(
    document: DocumentRecord,
    renderedText: string,
    pages: readonly ReadPage[],
    traceId: string,
  ): Promise<FieldsRead> {
    const answer = await this.gateway.generateObject(
      this.meta(
        document,
        "CUSTOMER_PO",
        traceId,
        EXTRACT_PO_FEATURE,
        EXTRACT_PO_PROMPT_VERSION,
      ),
      poExtractionCall(renderedText),
    );
    return this.result(
      "CUSTOMER_PO",
      EXTRACT_PO_PROMPT_VERSION,
      answer,
      this.po.assemble(poAnswerFromWire(answer.object), pages),
    );
  }

  private async readPackingList(
    document: DocumentRecord,
    renderedText: string,
    pages: readonly ReadPage[],
    traceId: string,
  ): Promise<FieldsRead> {
    const answer = await this.gateway.generateObject(
      this.meta(
        document,
        "PACKING_LIST",
        traceId,
        EXTRACT_PACKING_LIST_FEATURE,
        EXTRACT_PACKING_LIST_PROMPT_VERSION,
      ),
      packingListExtractionCall(renderedText),
    );
    return this.result(
      "PACKING_LIST",
      EXTRACT_PACKING_LIST_PROMPT_VERSION,
      answer,
      this.packingList.assemble(
        packingListAnswerFromWire(answer.object),
        pages,
      ),
    );
  }

  private async readPi(
    document: DocumentRecord,
    renderedText: string,
    pages: readonly ReadPage[],
    traceId: string,
  ): Promise<FieldsRead> {
    const answer = await this.gateway.generateObject(
      this.meta(
        document,
        "PROFORMA_INVOICE",
        traceId,
        EXTRACT_PI_FEATURE,
        EXTRACT_PI_PROMPT_VERSION,
      ),
      piExtractionCall(renderedText),
    );
    return this.result(
      "PROFORMA_INVOICE",
      EXTRACT_PI_PROMPT_VERSION,
      answer,
      this.pi.assemble(
        piAnswerFromWire(answer.object),
        pages,
        this.issuerOf(pages),
      ),
    );
  }

  /**
   * Whose paper a proforma invoice is by its page's own words, with the rule
   * that suggests it to the person who decides (ADR 0113). Their card counts the
   * name that was read as well. The note on the customer doubts that very name,
   * so it must not lean on it.
   */
  private issuerOf(pages: readonly ReadPage[]): PayeeIssuer {
    const { parties } = this.paymentBox.read(pages);
    return this.payees.suggested(parties) ?? "OWN";
  }

  private async readInvoice(
    document: DocumentRecord,
    renderedText: string,
    pages: readonly ReadPage[],
    traceId: string,
  ): Promise<FieldsRead> {
    const answer = await this.gateway.generateObject(
      this.meta(
        document,
        "SALES_INVOICE",
        traceId,
        EXTRACT_INVOICE_FEATURE,
        EXTRACT_INVOICE_PROMPT_VERSION,
      ),
      invoiceExtractionCall(renderedText),
    );
    return this.result(
      "SALES_INVOICE",
      EXTRACT_INVOICE_PROMPT_VERSION,
      answer,
      this.invoice.assemble(invoiceAnswerFromWire(answer.object), pages),
    );
  }

  private result(
    readAs: ReadableDocumentType,
    promptVersion: string,
    answer: {
      readonly mock: boolean;
      readonly usage: { readonly model: string };
    },
    assembled: FieldsOutcome,
  ): FieldsRead {
    if (!assembled.ok) return { ok: false };
    return {
      ok: true,
      readAs,
      mock: answer.mock,
      model: answer.usage.model,
      promptVersion,
      fields: assembled.fields,
      lines: assembled.lines,
      warnings: assembled.warnings,
    };
  }
}
