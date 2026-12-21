import type { SparkAskResult } from "@orderpilot/shared";
import {
  sparkAsk,
  sparkCreate,
} from "@/lib/api/generated/endpoints/spark/spark";
import { ApiError } from "@/lib/api/errors";

/**
 * Where Spark's answers come from. The chat asks this and nothing else, so
 * what answers can change (a streamed answer is the next step) without the
 * panel changing.
 */
export interface SparkAnswerer {
  /** Asks in the current conversation, starting one if there is none. */
  answer(question: string, signal: AbortSignal): Promise<SparkAskResult>;
  /** The next question starts a new conversation. */
  forget(): void;
  /** The next question goes on in a conversation the person opened again. */
  resume(conversationId: string): void;
}

/**
 * The answerer that asks the API (`/spark/conversations`). It goes through
 * the generated client and so the app's one `ApiClient`: the CSRF header, one
 * refresh of an expired session, and the trace id on an error. It makes the
 * person's current conversation on the first question and keeps its id for
 * the next ones.
 *
 * A request that is aborted is only abandoned on this side. The server does
 * not hear of it and may still finish the answer, which is then stored: it
 * shows when the conversation is opened again.
 */
export class ServerAnswerer implements SparkAnswerer {
  private conversationId: string | null = null;

  async answer(question: string, signal: AbortSignal): Promise<SparkAskResult> {
    const id = this.conversationId ?? (await this.start(signal));
    try {
      return (await sparkAsk(id, { question }, signal)).data;
    } catch (error) {
      // The conversation is gone (archived elsewhere): the next question starts afresh.
      if (error instanceof ApiError && error.status === 404) this.forget();
      throw error;
    }
  }

  forget(): void {
    this.conversationId = null;
  }

  resume(conversationId: string): void {
    this.conversationId = conversationId;
  }

  private async start(signal: AbortSignal): Promise<string> {
    const { data } = await sparkCreate({}, signal);
    this.conversationId = data.id;
    return data.id;
  }
}
