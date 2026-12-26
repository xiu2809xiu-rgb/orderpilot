import {
  SPARK_MAX_OPENS,
  aiProviderSettingSchema,
  sparkErrorCodeSchema,
  sparkPlaceSchema,
  sparkSourceSchema,
  sparkStepSchema,
  type SparkConversation,
  type SparkMessage,
  type SparkPlace,
  type SparkSource,
} from "@orderpilot/shared";
import type {
  StoredConversation,
  StoredMessage,
} from "./spark-conversation.repository.js";

/**
 * The chips of a stored answer, one by one: a source that no longer fits the
 * contract (a page of 0, say) is dropped alone, and never takes the others
 * with it. A column that is not a list reads as none.
 */
export function sourcesOf(stored: unknown): SparkSource[] {
  if (!Array.isArray(stored)) return [];
  return stored.flatMap((item: unknown) => {
    const parsed = sparkSourceSchema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
}

/**
 * The places of a stored answer, one by one: a place this version no longer
 * knows is dropped alone, so an old answer never breaks its conversation.
 */
export function opensOf(stored: unknown): SparkPlace[] {
  if (!Array.isArray(stored)) return [];
  return stored
    .flatMap((item: unknown) => {
      const parsed = sparkPlaceSchema.safeParse(item);
      return parsed.success ? [parsed.data] : [];
    })
    .slice(0, SPARK_MAX_OPENS);
}

/** What a person reads of a stored conversation. */
export function conversationOf(stored: StoredConversation): SparkConversation {
  return {
    id: stored.id,
    title: stored.title,
    createdAt: stored.createdAt.toISOString(),
    updatedAt: stored.updatedAt.toISOString(),
    messageCount: stored.messageCount,
  };
}

/**
 * What a person reads of a stored message. The JSON columns are read through
 * their schemas, so a row that no longer fits shows as empty and never as an
 * error page. Tokens are not here: the usage record holds them.
 */
export function messageOf(stored: StoredMessage): SparkMessage {
  const provider = aiProviderSettingSchema.safeParse(stored.provider);
  return {
    id: stored.id,
    conversationId: stored.conversationId,
    seq: stored.seq,
    role: stored.role,
    status: stored.status,
    text: stored.content,
    sources: sourcesOf(stored.sources),
    opens: opensOf(stored.opens),
    steps: sparkStepSchema.array().catch([]).parse(stored.steps),
    provider:
      provider.success && stored.model !== null && stored.mock !== null
        ? { provider: provider.data, model: stored.model, mock: stored.mock }
        : null,
    errorCode: sparkErrorCodeSchema
      .nullable()
      .catch(null)
      .parse(stored.errorCode),
    createdAt: stored.createdAt.toISOString(),
  };
}
