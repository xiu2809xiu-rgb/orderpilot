// The contract of Spark's routes (P-95): a person's conversations with the
// assistant, and the question and answer of each turn. Spark answers through
// the AI gateway with read-only tools that run as the person asking, and
// nothing it says writes, approves, posts, pays or sends.

import { z } from "zod";
import { classifiedDocumentTypeSchema } from "./document-classification.js";
import {
  DOCUMENT_FILTER_MAX,
  DOCUMENT_FOUND_PARTS_MAX,
  documentSearchSchema,
} from "./document-cabinet.js";
import { dataEnvelope, pageEnvelope } from "./envelope.js";
import { aiProviderSettingSchema } from "./ai.js";
import type { Permission } from "./permissions.js";

/** The longest question. A longer one is refused: the model is paid for by the token. */
export const SPARK_QUESTION_MAX_LENGTH = 2000;
export const SPARK_TITLE_MAX_LENGTH = 120;

export const SPARK_MESSAGE_ROLES = ["USER", "ASSISTANT"] as const;
export const sparkMessageRoleSchema = z.enum(SPARK_MESSAGE_ROLES);
export type SparkMessageRole = z.infer<typeof sparkMessageRoleSchema>;

/**
 * How an answer ended. A question is always OK. STOPPED is for a person who
 * stopped a streamed answer, which a later step adds.
 */
export const SPARK_MESSAGE_STATUSES = ["OK", "FAILED", "STOPPED"] as const;
export const sparkMessageStatusSchema = z.enum(SPARK_MESSAGE_STATUSES);
export type SparkMessageStatus = z.infer<typeof sparkMessageStatusSchema>;

/**
 * Why an answer failed, as a short code and never a message: the web words it.
 * These are the gateway's outcomes reduced to what a person may be told, so a
 * rule of the destination check is not named to whoever is probing it.
 */
export const SPARK_ERROR_CODES = [
  // The destination check said no, or a call of Spark's own tools was refused
  // and never put right (unknown tool, bad arguments, too many calls, no
  // permission). A tool step with status failed is not this: it leaves an OK
  // answer, and the step is the only mark of it.
  "refused",
  "timeout",
  "provider-error",
  // The provider refused the key. A wait will not help, so it is told apart
  // from an outage, and the person is pointed to the System admin's probe.
  "ai_key_refused",
  "invalid-output",
  "too-many-steps",
  // The daily call or cost limit on the real AI provider was reached, or the
  // day's use could not be read. Waiting for tomorrow, or a raised limit, helps.
  "daily-limit",
  "internal",
  // A question nobody answered in time, closed so the thread is not stuck.
  "abandoned",
] as const;
export const sparkErrorCodeSchema = z.enum(SPARK_ERROR_CODES);
export type SparkErrorCode = z.infer<typeof sparkErrorCodeSchema>;

const filedText = z.string().max(DOCUMENT_FILTER_MAX).nullable();

/**
 * What is filed about an upload that a search found (ADR 0133): enough for the
 * app to list it as the Documents page does. It is what was true when the
 * person asked. A press on it opens the upload as it is then.
 */
export const sparkFoundSchema = z.object({
  /** The name of its file. */
  name: z.string().min(1).max(200),
  type: classifiedDocumentTypeSchema.nullable(),
  documentNo: filedText,
  poNo: filedText,
  /** As it is printed on the paper, which is not a customer's record. */
  company: filedText,
  /** The part numbers it was found by. */
  foundParts: z
    .array(z.string().min(1).max(DOCUMENT_FILTER_MAX))
    .max(DOCUMENT_FOUND_PARTS_MAX),
  /** The words it was found by, so that the list can say why it is there. */
  search: z.string().max(100).optional(),
  /** The number of its customer and of its order, each only where it was found by it. The list shows neither otherwise. */
  customerNo: z.string().min(1).max(DOCUMENT_FILTER_MAX).optional(),
  orderNo: z.string().min(1).max(DOCUMENT_FILTER_MAX).optional(),
  /**
   * The whole search that found it, only where the answer made more than one.
   * The app writes it above the list, so that no second, wider search can pass
   * for the first.
   */
  searchedBy: documentSearchSchema.optional(),
  /** True when nothing holds what was asked for, and this only comes close. */
  close: z.boolean(),
  /** Whether the AI alone stands behind what is filed about it. */
  readByAi: z.boolean(),
});
export type SparkFound = z.infer<typeof sparkFoundSchema>;

/**
 * What a tool read to answer, labelled in the app as what Spark looked at. The
 * server builds each one from a tool's result, never from the model's words.
 * The web makes the link from its own routes.
 */
export const SPARK_SOURCE_KINDS = [
  "order",
  "item",
  "exception",
  "kpi",
  "query",
  "document",
  // A page of the help guide, by the id of its topic.
  "help",
] as const;
export const sparkSourceSchema = z
  .object({
    kind: z.enum(SPARK_SOURCE_KINDS),
    id: z.string().min(1).max(64),
    label: z.string().min(1).max(200),
    /**
     * For a document: the page of it that Spark read, from 1. Left out for every
     * other kind and for an answer stored before pages were recorded, so an old
     * answer still reads.
     */
    page: z.int().min(1).max(9999).optional(),
    /** For a document that a search found. The app lists it, and no model does. */
    found: sparkFoundSchema.optional(),
  })
  .refine(({ kind, found }) => found === undefined || kind === "document", {
    path: ["found"],
    error: "Only a document is found by a search.",
  });
export type SparkSource = z.infer<typeof sparkSourceSchema>;

/**
 * The places Spark may offer to open (ADR 0108). The model picks one of these
 * names and never writes an address: the server checks it against the person
 * asking, and the web makes the address from its own routes.
 */
export const SPARK_PAGE_NAMES = [
  "home",
  "tasks",
  "orders",
  "upload",
  "documents",
  "exceptions",
  "customers",
  "vendors",
  "items",
  "measures",
  "users",
  "roles",
  "audit",
  "monitoring",
  "connectors",
  "settings",
] as const;
export type SparkPageName = (typeof SPARK_PAGE_NAMES)[number];

/**
 * The permission each page needs, or null for a page everyone signed in has. It
 * is the web's own route and menu entry, the stricter of the two where they
 * differ, and a test in the web holds the two together.
 */
export const SPARK_PAGES: Readonly<Record<SparkPageName, Permission | null>> = {
  home: null,
  tasks: "tasks.complete",
  orders: "orders.read",
  upload: "documents.upload",
  documents: "documents.upload",
  exceptions: "exceptions.read",
  customers: "orders.read",
  vendors: "orders.read",
  items: "orders.read",
  measures: "insights.read",
  users: "users.read",
  roles: "roles.read",
  audit: "audit.read",
  monitoring: "aiUsage.read",
  connectors: "settings.manage",
  settings: null,
};

/** The records Spark may offer to open. A document is one of the person's own uploads. */
export const SPARK_RECORD_NAMES = [
  "order",
  "item",
  "customer",
  "vendor",
  "document",
] as const;
export type SparkRecordName = (typeof SPARK_RECORD_NAMES)[number];

/** The permission the page of each record needs. */
export const SPARK_RECORDS: Readonly<Record<SparkRecordName, Permission>> = {
  order: "orders.read",
  item: "orders.read",
  customer: "orders.read",
  vendor: "orders.read",
  document: "documents.upload",
};

export const SPARK_PLACE_NAMES = [
  ...SPARK_PAGE_NAMES,
  ...SPARK_RECORD_NAMES,
] as const;
export type SparkPlaceName = (typeof SPARK_PLACE_NAMES)[number];

export const isSparkPage = (name: SparkPlaceName): name is SparkPageName =>
  Object.hasOwn(SPARK_PAGES, name);

/** The tabs of an order's page that an offer may name. */
export const SPARK_ORDER_TABS = [
  "lines",
  "documents",
  "checks",
  "messages",
  "activity",
  "versions",
] as const;
export type SparkOrderTab = (typeof SPARK_ORDER_TABS)[number];

/** What a tab needs beside the permission of the order's page. The others need no more. */
const TAB_NEEDS: Readonly<Partial<Record<SparkOrderTab, Permission>>> = {
  messages: "drafts.read",
};

/** The sections of Settings that an offer, or a page of the help guide, may name. */
export const SPARK_SETTINGS_SECTIONS = [
  "account",
  "privacy",
  "appearance",
  "ai",
  "shortcuts",
  "help",
  "health",
  "pictures",
] as const;
export type SparkSettingsSection = (typeof SPARK_SETTINGS_SECTIONS)[number];

/** Settings is everybody's page, but these sections of it are not. */
const SECTION_NEEDS: Readonly<
  Partial<Record<SparkSettingsSection, Permission>>
> = {
  health: "settings.manage",
  pictures: "users.manage",
};

/** The most places one answer offers. */
export const SPARK_MAX_OPENS = 3;

// A record's number or id and nothing that could read as an address or a path.
const RECORD_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/**
 * One place an answer offers to open. The server builds it from a record it
 * read as the person asking, never from the model's words. A record has an id
 * and a page has none; a tab belongs to an order and a section to Settings; a
 * name and a page number belong to a document, whose id a person cannot read;
 * a search belongs to the Documents page.
 */
export const sparkPlaceSchema = z
  .object({
    place: z.enum(SPARK_PLACE_NAMES),
    id: z.string().max(64).regex(RECORD_ID).optional(),
    name: z.string().min(1).max(200).optional(),
    tab: z.enum(SPARK_ORDER_TABS).optional(),
    section: z.enum(SPARK_SETTINGS_SECTIONS).optional(),
    page: z.int().min(1).max(9999).optional(),
    /** What the Documents page searches for, and how many matched when the person asked. */
    find: z
      .object({ filters: documentSearchSchema, matched: z.int().min(1) })
      .optional(),
  })
  .superRefine((value, context) => {
    const refuse = (path: string, message: string) => {
      context.addIssue({ code: "custom", path: [path], message });
    };
    const record = SPARK_RECORD_NAMES.some((name) => name === value.place);
    const document = value.place === "document";
    if (record && value.id === undefined) refuse("id", "A record needs an id.");
    if (!record && value.id !== undefined) refuse("id", "A page has no id.");
    if (value.tab !== undefined && value.place !== "order") {
      refuse("tab", "Only an order has tabs.");
    }
    if (value.section !== undefined && value.place !== "settings") {
      refuse("section", "Only Settings has sections.");
    }
    if (document !== (value.name !== undefined)) {
      refuse("name", "A document has a name, and nothing else does.");
    }
    if (value.page !== undefined && !document) {
      refuse("page", "Only a document has a page number.");
    }
    if (value.find !== undefined && value.place !== "documents") {
      refuse("find", "Only the Documents page has a search.");
    }
  });
export type SparkPlace = z.infer<typeof sparkPlaceSchema>;

/** Every permission a person needs to open a place, its tab or section included. */
export function sparkPlaceNeeds({
  place,
  tab,
  section,
}: Pick<SparkPlace, "place" | "tab" | "section">): readonly Permission[] {
  const page = isSparkPage(place) ? SPARK_PAGES[place] : SPARK_RECORDS[place];
  const ofTab = place === "order" && tab !== undefined ? TAB_NEEDS[tab] : null;
  const ofSection =
    place === "settings" && section !== undefined
      ? SECTION_NEEDS[section]
      : null;
  return [page, ofTab, ofSection].filter(
    (one) => one !== null && one !== undefined,
  );
}

/** A tool the model asked for: whether it ran, was refused or failed. */
export const sparkStepSchema = z.object({
  tool: z.string().min(1).max(64),
  status: z.enum(["ran", "refused", "failed"]),
  durationMs: z.int().min(0).optional(),
});
export type SparkStep = z.infer<typeof sparkStepSchema>;

/** Which provider and model wrote an answer, so the app can say "Mock AI". */
export const sparkProviderSchema = z.object({
  provider: aiProviderSettingSchema,
  model: z.string().min(1),
  mock: z.boolean(),
});
export type SparkProvider = z.infer<typeof sparkProviderSchema>;

/**
 * Tokens and cost are not here: the usage record of the call holds them, for
 * those who may read AI use. `text` is empty for a failed answer, and
 * `errorCode` says why.
 */
export const sparkMessageSchema = z.object({
  id: z.uuid(),
  conversationId: z.uuid(),
  /** 1, 2, 3 ... within the conversation. */
  seq: z.int().min(1),
  role: sparkMessageRoleSchema,
  status: sparkMessageStatusSchema,
  text: z.string(),
  sources: z.array(sparkSourceSchema),
  /** The places the answer offers to open, each behind a button the person presses. */
  opens: z.array(sparkPlaceSchema).max(SPARK_MAX_OPENS),
  steps: z.array(sparkStepSchema),
  provider: sparkProviderSchema.nullable(),
  errorCode: sparkErrorCodeSchema.nullable(),
  createdAt: z.iso.datetime(),
});
export type SparkMessage = z.infer<typeof sparkMessageSchema>;

/** A conversation as a list shows it. The title is null until the first question. */
export const sparkConversationSchema = z.object({
  id: z.uuid(),
  title: z.string().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  messageCount: z.int().min(0),
});
export type SparkConversation = z.infer<typeof sparkConversationSchema>;

export const sparkConversationParamsSchema = z.object({
  conversationId: z.uuid(),
});

/** Strict, so a client cannot slip a field the server would one day read. */
export const sparkCreateConversationSchema = z.strictObject({
  title: z.string().trim().min(1).max(SPARK_TITLE_MAX_LENGTH).optional(),
});
export type SparkCreateConversation = z.infer<
  typeof sparkCreateConversationSchema
>;

export const sparkAskSchema = z.strictObject({
  question: z.string().trim().min(1).max(SPARK_QUESTION_MAX_LENGTH),
});
export type SparkAsk = z.infer<typeof sparkAskSchema>;

export const sparkConversationListResponseSchema = pageEnvelope(
  sparkConversationSchema,
);
export const sparkConversationResponseSchema = dataEnvelope(
  sparkConversationSchema,
);

export const sparkConversationDetailSchema = z.object({
  conversation: sparkConversationSchema,
  messages: z.array(sparkMessageSchema),
});
export type SparkConversationDetail = z.infer<
  typeof sparkConversationDetailSchema
>;
export const sparkConversationDetailResponseSchema = dataEnvelope(
  sparkConversationDetailSchema,
);

/** A failed answer is still a 201 with `status: FAILED`: the thread keeps it. */
export const sparkAskResultSchema = z.object({
  question: sparkMessageSchema,
  answer: sparkMessageSchema,
});
export type SparkAskResult = z.infer<typeof sparkAskResultSchema>;
export const sparkAskResponseSchema = dataEnvelope(sparkAskResultSchema);

/**
 * What the web app may offer for dictation. It is advice to the web app, not a
 * policy control: the browser's own speech service is outside the AI gateway,
 * and a browser could ignore the answer. A failed or missing answer counts as
 * false on the web side.
 */
export const sparkDictationSchema = z.object({
  browserService: z.boolean(),
});
export type SparkDictation = z.infer<typeof sparkDictationSchema>;
export const sparkDictationResponseSchema = dataEnvelope(sparkDictationSchema);
