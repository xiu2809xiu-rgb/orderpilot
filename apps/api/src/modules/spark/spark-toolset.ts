import { Inject, Injectable } from "@nestjs/common";
import { AiRefusalAuditor } from "../ai/ai-refusal.auditor.js";
import { AiToolPermissionAsker } from "../ai/ai-tool-permission.asker.js";
import type { AiCallContext } from "../ai/domain/ai-call-context.js";
import type { ReadOnlyTool } from "../ai/domain/read-only-tool.js";
import { DocumentSparkReadService } from "../documents/document-spark-read.service.js";
import type { DocumentActor } from "../documents/document-types.js";
import { MasterDataService } from "../master-data/master-data.service.js";
import { OrdersService } from "../orders/orders.service.js";
import type { SparkRun } from "./spark-run.js";
import { CHECK_STOCK, checkStockTool } from "./tools/check-stock.tool.js";
import {
  FIND_DOCUMENTS,
  findDocumentsTool,
} from "./tools/find-documents.tool.js";
import { GET_DOCUMENT, getDocumentTool } from "./tools/get-document.tool.js";
import { FIND_ORDERS, findOrdersTool } from "./tools/find-orders.tool.js";
import { GET_ORDER, getOrderTool } from "./tools/get-order.tool.js";
import { OFFER_TO_OPEN, offerToOpenTool } from "./tools/offer-to-open.tool.js";
import { SEARCH_HELP, searchHelpTool } from "./tools/search-help.tool.js";

/** The names of Spark's tools: the run asks whether a refused call was one of these. */
export const SPARK_TOOL_NAMES: readonly string[] = [
  CHECK_STOCK,
  FIND_ORDERS,
  GET_ORDER,
  SEARCH_HELP,
  OFFER_TO_OPEN,
  FIND_DOCUMENTS,
  GET_DOCUMENT,
];

/**
 * Whoever may upload may have Spark read their own uploads, and nobody else is
 * offered the two tools at all. The model cannot ask for a tool it was never
 * shown, so another role gets no refusal to recover from, and no document chip.
 */
const DOCUMENT_TOOLS_PERMISSION = "documents.upload";

/**
 * Makes Spark's tools for ONE question. They are read-only by construction
 * (`defineReadOnlyTool` has no write path) and each is bound to the run of
 * that question, so what it looked at lands in that answer's sources and
 * nowhere else. They hold three read services and nothing that writes a
 * record: the import guard of this module keeps it so. The refusal auditor
 * writes only the trail of a "no".
 */
@Injectable()
export class SparkToolset {
  constructor(
    @Inject(MasterDataService) private readonly masterData: MasterDataService,
    @Inject(OrdersService) private readonly orders: OrdersService,
    @Inject(DocumentSparkReadService)
    private readonly documents: DocumentSparkReadService,
    @Inject(AiToolPermissionAsker)
    private readonly permissions: AiToolPermissionAsker,
    @Inject(AiRefusalAuditor) private readonly refusals: AiRefusalAuditor,
  ) {}

  /**
   * `actor` is the person's whole scope (account, role, and in a demo the
   * sign-in), and the two document tools cannot be made without it: the tool
   * context carries only a user id and a role, which cannot tell two demo
   * visitors of one role apart.
   */
  async forRun(
    run: SparkRun,
    actor: DocumentActor,
    call: AiCallContext,
  ): Promise<readonly ReadOnlyTool[]> {
    const tools = [
      checkStockTool(this.masterData, run),
      findOrdersTool(this.orders, run),
      getOrderTool(this.orders, run),
      searchHelpTool(this.permissions, run),
      offerToOpenTool(
        {
          orders: this.orders,
          masterData: this.masterData,
          documents: this.documents,
          permissions: this.permissions,
          refusals: this.refusals,
        },
        run,
        actor,
        call,
      ),
    ];
    const decision = await this.permissions.ask({
      actor: { userId: actor.userId, role: actor.role },
      permission: DOCUMENT_TOOLS_PERMISSION,
      toolName: "spark_document_tools",
      traceId: call.traceId,
    });
    if (!decision.allowed) return tools;
    return [
      ...tools,
      findDocumentsTool(this.documents, run, actor),
      getDocumentTool(this.documents, run, actor),
    ];
  }
}
