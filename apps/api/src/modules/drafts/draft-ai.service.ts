import { randomUUID } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import type { DraftKind, Role } from "@orderpilot/shared";
import { AppConfig } from "../../config/app-config.js";
import { AiStatusService } from "../ai/ai-status.service.js";
import { LlmGateway } from "../ai/llm-gateway.js";
import type { DraftSourceOrder } from "./domain/draft-order.js";
import { draftOriginOf } from "./domain/draft-origin.js";
import {
  DRAFT_FEATURE,
  DRAFT_INSTRUCTIONS,
  DRAFT_PROMPT_VERSION,
  DraftPrompt,
} from "./domain/draft-prompt.js";
import type { DraftText } from "./drafts.service.js";

/** Who asked for the text. The AI is never the actor: a person pressed the button. */
export interface DraftAuthor {
  readonly userId: string;
  readonly role: Role;
  readonly requestId: string;
}

/**
 * Asks the AI gateway for the text of one draft. It is given the order's
 * facts as a fenced block of data and fixed instructions of ours, no tools,
 * and the person who asked as the actor. What comes back is a subject and a
 * body, nothing else, and nothing in this class can send, post or approve:
 * its constructor receives the gateway, the settings and a status reader, and
 * a test pins exactly that (ADR 0104).
 *
 * The call is outside any transaction, as the gateway requires. Throws what
 * the gateway throws: a refusal by the data policy, the daily ceiling, an
 * invalid answer or a provider failure. No draft exists yet when it does.
 */
@Injectable()
export class DraftAiService {
  private readonly prompt = new DraftPrompt();

  constructor(
    @Inject(LlmGateway) private readonly gateway: LlmGateway,
    @Inject(AppConfig) private readonly config: AppConfig,
    @Inject(AiStatusService) private readonly status: AiStatusService,
  ) {}

  async write(
    author: DraftAuthor,
    kind: DraftKind,
    order: DraftSourceOrder,
  ): Promise<DraftText> {
    // The trace id is the person's request id joined with a fresh id: it is
    // what finds this call's usage record, and nobody else can write it.
    const traceId = `${author.requestId}:${randomUUID()}`;
    const facts = this.prompt.factsOf(kind, order);
    const { object, mock, usage } = await this.gateway.generateObject(
      {
        feature: DRAFT_FEATURE,
        promptVersion: DRAFT_PROMPT_VERSION,
        classification: "confidential",
        origin: draftOriginOf(this.config.dataOrigin),
        actor: { userId: author.userId, role: author.role },
        traceId,
      },
      {
        instructions: DRAFT_INSTRUCTIONS,
        documents: [this.prompt.documentOf(facts)],
        schema: this.prompt.answerSchemaFor(facts),
      },
    );
    return {
      // A line break in a subject would be a header in a mail.
      subject: object.subject.replace(/\s+/g, " ").trim(),
      body: object.body.trim(),
      ai: {
        provider: this.status.status().provider,
        model: usage.model,
        mock,
        promptVersion: DRAFT_PROMPT_VERSION,
        traceId,
      },
    };
  }
}
