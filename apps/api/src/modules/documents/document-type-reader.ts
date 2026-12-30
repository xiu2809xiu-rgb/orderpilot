import { Inject, Injectable } from "@nestjs/common";
import { AppConfig } from "../../config/app-config.js";
import { LlmGateway } from "../ai/llm-gateway.js";
import type { DocumentRecord } from "./document-types.js";
import { documentOriginOf } from "./domain/document-origin.js";
import { sensitivityOf } from "./domain/document-sensitivity.js";
import {
  CLASSIFY_DOCUMENT_FEATURE,
  CLASSIFY_DOCUMENT_PROMPT_VERSION,
  classifyCall,
} from "./domain/extraction/classify-prompt.js";
import { typeAnswerFromWire } from "./domain/extraction/classify-wire-schema.js";
import type { ReadPage } from "./domain/extraction/segment-index.js";
import {
  TypeAssembler,
  type ScoredType,
} from "./domain/extraction/type-assembler.js";

/** What the type call came to: the scored type, and who answered. */
export interface TypeRead {
  readonly scored: ScoredType;
  readonly mock: boolean;
  readonly model: string;
  readonly promptVersion: string;
}

/**
 * The first of the two model calls of a fields run (A-1, ADR 0095): asks the
 * gateway what kind of document the stored text is, and has the server score
 * the answer. It holds the call's shape in one place, so that the fields
 * service stays about reading. The call is outside any transaction.
 *
 * The origin is the server's own rule, never the request's: a real document is
 * refused by area 4's policy here, before any of it is sent. No tools, because
 * a call with no person behind it may not have any.
 */
@Injectable()
export class DocumentTypeReader {
  private readonly assembler = new TypeAssembler();

  constructor(
    @Inject(LlmGateway) private readonly gateway: LlmGateway,
    @Inject(AppConfig) private readonly config: AppConfig,
  ) {}

  /** Throws what the gateway throws: a refusal, the daily limit, an invalid answer or a provider failure. */
  async read(
    document: DocumentRecord,
    renderedText: string,
    pages: readonly ReadPage[],
    traceId: string,
  ): Promise<TypeRead> {
    const answer = await this.gateway.generateObject(
      {
        feature: CLASSIFY_DOCUMENT_FEATURE,
        promptVersion: CLASSIFY_DOCUMENT_PROMPT_VERSION,
        // Asked before the type is known, so the page may be one with an account on it.
        classification: sensitivityOf(null),
        origin: documentOriginOf(this.config.dataOrigin, document.attested),
        actor: null,
        traceId,
        documentId: document.id,
      },
      classifyCall(renderedText),
    );
    const scored = this.assembler.assemble(
      typeAnswerFromWire(answer.object),
      pages,
    );
    return {
      scored,
      mock: answer.mock,
      model: answer.usage.model,
      promptVersion: CLASSIFY_DOCUMENT_PROMPT_VERSION,
    };
  }
}
