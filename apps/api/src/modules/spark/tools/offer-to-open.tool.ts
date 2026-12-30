import {
  isSparkPage,
  SPARK_ORDER_TABS,
  SPARK_PLACE_NAMES,
  SPARK_SETTINGS_SECTIONS,
  sparkPlaceNeeds,
  type SparkPageName,
  type SparkPlace,
  type SparkRecordName,
} from "@orderpilot/shared";
import { z } from "zod";
import { NotFoundError } from "../../../common/domain-error.js";
import type { AiRefusalAuditor } from "../../ai/ai-refusal.auditor.js";
import type { AiToolPermissionAsker } from "../../ai/ai-tool-permission.asker.js";
import type { AiCallContext } from "../../ai/domain/ai-call-context.js";
import {
  defineReadOnlyTool,
  type ToolContext,
} from "../../ai/domain/read-only-tool.js";
import type { DocumentSparkReadService } from "../../documents/document-spark-read.service.js";
import type { DocumentActor } from "../../documents/document-types.js";
import type { MasterDataService } from "../../master-data/master-data.service.js";
import type { OrdersService } from "../../orders/orders.service.js";
import type { SparkRun } from "../spark-run.js";
import {
  offeredOpen,
  refusedOpen,
  type OpenRefusal,
  type OpenResult,
} from "./spark-open-results.js";
import { cut } from "./spark-tool-results.js";

export const OFFER_TO_OPEN = "offer_to_open";

// Strict, so a model cannot slip an address beside a place.
const inputSchema = z.strictObject({
  place: z
    .enum(SPARK_PLACE_NAMES)
    .describe(
      "A page of the app, or the kind of one record: order, item, customer, vendor or document (one of the person's own uploads).",
    ),
  id: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .optional()
    .describe(
      "For a record only: the order, item, customer or vendor number, or the upload's id from find_documents.",
    ),
  tab: z
    .enum(SPARK_ORDER_TABS)
    .optional()
    .describe("For an order only: the tab of its page."),
  section: z
    .enum(SPARK_SETTINGS_SECTIONS)
    .optional()
    .describe("For settings only: the section of it. The help guide is help."),
  page: z
    .int()
    .min(1)
    .max(9999)
    .optional()
    .describe("For an upload only: the page of the document."),
});
type OfferInput = z.output<typeof inputSchema>;

/** The read services and the two controls the tool needs. It holds nothing that writes a record. */
export interface OfferToOpenDeps {
  readonly orders: Pick<OrdersService, "one">;
  readonly masterData: Pick<MasterDataService, "item" | "customer" | "vendor">;
  readonly documents: Pick<DocumentSparkReadService, "openable">;
  readonly permissions: Pick<AiToolPermissionAsker, "ask">;
  readonly refusals: Pick<AiRefusalAuditor, "toolRefused">;
}

/**
 * Offers ONE place for the person to open (ADR 0108). The model picks a name
 * from a closed list; the place that is kept is built here, from the asking
 * person's permissions and from the record as its own page's service reads it.
 * A "no" is an answer the model reads and not a refused step, and one for a
 * permission is audited as any refused tool call is.
 */
export function offerToOpenTool(
  deps: OfferToOpenDeps,
  run: SparkRun,
  actor: DocumentActor,
  call: AiCallContext,
) {
  return defineReadOnlyTool({
    name: OFFER_TO_OPEN,
    description:
      "Puts a button under your answer that opens a page, a record, a tab of an order or one of the person's own uploads. It opens nothing itself: the person presses the button. At most three in one answer.",
    permission: "spark.use",
    inputSchema,
    async execute(input, context): Promise<OpenResult> {
      const name = input.place;
      for (const needs of sparkPlaceNeeds(input)) {
        const decision = await deps.permissions.ask({
          actor: context.actor,
          permission: needs,
          toolName: OFFER_TO_OPEN,
          traceId: context.traceId,
        });
        if (!decision.allowed) {
          await deps.refusals.toolRefused({
            kind: "permission-denied",
            toolName: OFFER_TO_OPEN,
            actor: context.actor,
            permission: needs,
            reason: decision.reason ?? "not-allowed",
            count: 1,
            context: call,
          });
          return refusedOpen("no_access");
        }
      }
      // An upload's gate audits the name it gives, so it is not asked for a button with no room.
      if (name === "document" && !run.hasRoomFor(name, input.id)) {
        return refusedOpen("too_many");
      }
      const found = isSparkPage(name)
        ? pageOf(name, input.section)
        : await recordOf(deps, actor, name, input, context);
      if (typeof found === "string") return refusedOpen(found);
      const kept = run.addPlace(found);
      if (kept === "full") return refusedOpen("too_many");
      // A number the contract will not hold (a space in it, say) is not offered.
      if (kept === "invalid") return refusedOpen("not_found");
      return offeredOpen(found);
    },
  });
}

/** A page, and only for Settings its section: a model may send one with any page. */
const pageOf = (
  name: SparkPageName,
  section: OfferInput["section"],
): SparkPlace =>
  name === "settings" && section !== undefined
    ? { place: name, section }
    : { place: name };

/** The place of one record, read as the person, or the word for why there is none. */
async function recordOf(
  deps: OfferToOpenDeps,
  actor: DocumentActor,
  name: SparkRecordName,
  input: OfferInput,
  context: ToolContext,
): Promise<SparkPlace | OpenRefusal> {
  if (input.id === undefined) return "needs_id";
  if (name === "document") {
    return documentOf(deps, actor, input.id, input.page, context.traceId);
  }
  // Record numbers are codes, written in capitals: the stored one is the service's.
  const no = input.id.toUpperCase();
  const { role } = context.actor;
  try {
    switch (name) {
      case "order": {
        const order = await deps.orders.one(no, role);
        return {
          place: name,
          id: order.orderNo,
          ...(input.tab === undefined ? {} : { tab: input.tab }),
        };
      }
      case "item":
        return { place: name, id: (await deps.masterData.item(no, role)).no };
      case "customer":
        return {
          place: name,
          id: (await deps.masterData.customer(no, role)).no,
        };
      case "vendor":
        return { place: name, id: (await deps.masterData.vendor(no, role)).no };
    }
  } catch (error) {
    if (error instanceof NotFoundError) return "not_found";
    throw error;
  }
}

/** An upload only through the documents module's own gate (ADR 0092). */
async function documentOf(
  deps: OfferToOpenDeps,
  actor: DocumentActor,
  id: string,
  page: number | undefined,
  traceId: string,
): Promise<SparkPlace | OpenRefusal> {
  // A word that is no id cannot be one of the person's uploads.
  if (!z.uuid().safeParse(id).success) return "not_found";
  const upload = await deps.documents.openable(actor, id, traceId);
  if (upload.kind === "not_found") return "not_found";
  if (upload.kind === "refused") {
    return upload.reason === "price_hidden" ? "no_access" : "not_offered";
  }
  const pages = upload.pageCount ?? 0;
  return {
    place: "document",
    id: upload.id,
    name: cut(upload.name) || "upload",
    ...(page === undefined || page > pages ? {} : { page }),
  };
}
