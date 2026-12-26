import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from "@nestjs/common";
import {
  ApiBody,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from "@nestjs/swagger";
import {
  attachDocumentSchema,
  createSalesOrderSchema,
  orderAttachmentListResponseSchema,
  orderAttachmentResponseSchema,
  orderMatchesResponseSchema,
  orderSeedResponseSchema,
  orderSourceResponseSchema,
  navisionNoSchema,
  patchSalesOrderSchema,
  salesOrderListSchema,
  salesOrderQuerySchema,
  salesOrderResponseSchema,
  submitSalesOrderSchema,
  voidSalesOrderSchema,
  type AttachDocumentBody,
  type CreateSalesOrderBody,
  type PatchSalesOrderBody,
  type SalesOrderQuery,
  type SubmitSalesOrderBody,
  type VoidSalesOrderBody,
} from "@orderpilot/shared";
import type { Request } from "express";
import { z } from "zod";
import type { AuthContext } from "../../auth/auth-context.js";
import { Auth, RequirePermission } from "../../auth/decorators.js";
import { openApiQuery, openApiSchema } from "../../common/openapi.js";
import { requestIdOf } from "../../common/request-id.js";
import { ZodValidationPipe } from "../../common/zod-validation.pipe.js";
import { OrderAttachmentService } from "./order-attachment.service.js";
import { OrderMatchesService } from "./order-matches.service.js";
import { OrderSeedService } from "./order-seed.service.js";
import { OrderSourceReadService } from "./order-source-read.service.js";
import { OrdersService } from "./orders.service.js";
import { OrdersWriteService, type WriteInfo } from "./orders-write.service.js";

const orderNoParam = new ZodValidationPipe(navisionNoSchema);
const documentIdParam = new ZodValidationPipe(z.uuid());

/** The request's place and the sign-in's family: a document is its uploader's own by scope. */
function infoOf(req: Request, auth?: AuthContext): WriteInfo {
  return {
    ip: req.ip ?? null,
    traceId: requestIdOf(req),
    ...(auth ? { demo: auth.demo, sessionId: auth.sessionId } : {}),
  };
}

/**
 * Reads need `orders.read`. A write names its own permission on the handler,
 * and a handler's decorator wins over the class's, so a role that can only read
 * is refused there. A draft is written, then submitted (ADR 0047, 0073).
 */
@ApiTags("Orders")
@Controller("orders")
@RequirePermission("orders.read")
export class OrdersController {
  constructor(
    @Inject(OrdersService) private readonly orders: OrdersService,
    @Inject(OrdersWriteService) private readonly writes: OrdersWriteService,
    @Inject(OrderSeedService) private readonly seeds: OrderSeedService,
    @Inject(OrderSourceReadService)
    private readonly sources: OrderSourceReadService,
    @Inject(OrderAttachmentService)
    private readonly attachments: OrderAttachmentService,
    @Inject(OrderMatchesService)
    private readonly matchesOf: OrderMatchesService,
  ) {}

  @Get()
  @ApiOperation({
    summary:
      "Orders, samples and stored, a page at a time. Amounts are masked by role",
  })
  @openApiQuery(salesOrderQuerySchema)
  @ApiOkResponse({ schema: openApiSchema(salesOrderListSchema) })
  async list(
    @Query(new ZodValidationPipe(salesOrderQuerySchema))
    query: SalesOrderQuery,
    @Auth() auth: AuthContext,
  ) {
    const page = await this.orders.list(query, auth.user.role);
    return {
      data: page.items,
      meta: { page: page.page, pageSize: page.pageSize, total: page.total },
    };
  }

  // Two segments, so the one-segment `:orderNo` route below cannot take it.
  @Get("from-document/:documentId")
  @RequirePermission("orders.create")
  @ApiParam({ name: "documentId", schema: { type: "string", format: "uuid" } })
  @ApiOperation({
    summary:
      "The seed of an order from a confirmed customer PO: the confirmed values, matched to Business Central numbers. Nothing is written",
  })
  @ApiOkResponse({ schema: openApiSchema(orderSeedResponseSchema) })
  async seed(
    @Param("documentId", documentIdParam) documentId: string,
    @Auth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return {
      data: await this.seeds.forDocument(
        { actor: auth.user, ...infoOf(req, auth) },
        documentId,
      ),
    };
  }

  @Get(":orderNo/source-document")
  @ApiParam({ name: "orderNo", schema: { type: "string" } })
  @ApiOperation({
    summary:
      "The customer PO an order was made from, or null for an order typed in. Only its uploader gets the document id and file name",
  })
  @ApiOkResponse({ schema: openApiSchema(orderSourceResponseSchema) })
  async source(
    @Param("orderNo", orderNoParam) orderNo: string,
    @Auth() auth: AuthContext,
  ) {
    return {
      data: await this.sources.read(orderNo, auth.user, {
        demo: auth.demo,
        sessionId: auth.sessionId,
      }),
    };
  }

  @Get(":orderNo/matches")
  @ApiParam({ name: "orderNo", schema: { type: "string" } })
  @ApiOperation({
    summary:
      "The customer and item lines of an order, each with the Business Central record its number matched and the look-alikes with another number. A name is never the match",
  })
  @ApiOkResponse({ schema: openApiSchema(orderMatchesResponseSchema) })
  async matches(
    @Param("orderNo", orderNoParam) orderNo: string,
    @Auth() auth: AuthContext,
  ) {
    return { data: await this.matchesOf.forOrder(orderNo, auth.user.role) };
  }

  @Get(":orderNo/attachments")
  @ApiParam({ name: "orderNo", schema: { type: "string" } })
  @ApiOperation({
    summary:
      "The files attached to an order, with their states. Only a file's uploader gets its id and name",
  })
  @ApiOkResponse({ schema: openApiSchema(orderAttachmentListResponseSchema) })
  async attachmentsOf(
    @Param("orderNo", orderNoParam) orderNo: string,
    @Auth() auth: AuthContext,
  ) {
    return {
      data: await this.attachments.list(orderNo, auth.user, {
        demo: auth.demo,
        sessionId: auth.sessionId,
      }),
    };
  }

  @Get(":orderNo")
  @ApiParam({ name: "orderNo", schema: { type: "string" } })
  @ApiOperation({
    summary: "One order with its lines and what falls short of stock",
  })
  @ApiOkResponse({ schema: openApiSchema(salesOrderResponseSchema) })
  async one(
    @Param("orderNo", orderNoParam) orderNo: string,
    @Auth() auth: AuthContext,
  ) {
    return { data: await this.orders.one(orderNo, auth.user.role) };
  }

  @Post()
  @RequirePermission("orders.create")
  @ApiOperation({
    summary:
      "Start a draft order. One customer and PO number is one order: a repeat is a 409 that names it",
  })
  @ApiBody({ schema: openApiSchema(createSalesOrderSchema) })
  @ApiCreatedResponse({ schema: openApiSchema(salesOrderResponseSchema) })
  async create(
    @Body(new ZodValidationPipe(createSalesOrderSchema))
    body: CreateSalesOrderBody,
    @Auth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return {
      data: await this.writes.create(body, auth.user, infoOf(req, auth)),
    };
  }

  @Post(":orderNo/attachments")
  @RequirePermission("orders.edit", "documents.upload")
  @ApiParam({ name: "orderNo", schema: { type: "string" } })
  @ApiOperation({
    summary:
      "Attach a file the person uploaded (POST /documents) to a draft or submitted order. One audited step",
  })
  @ApiBody({ schema: openApiSchema(attachDocumentSchema) })
  @ApiCreatedResponse({ schema: openApiSchema(orderAttachmentResponseSchema) })
  async attach(
    @Param("orderNo", orderNoParam) orderNo: string,
    @Body(new ZodValidationPipe(attachDocumentSchema))
    body: AttachDocumentBody,
    @Auth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return {
      data: await this.attachments.attach(orderNo, body, {
        actor: auth.user,
        ...infoOf(req, auth),
      }),
    };
  }

  @Patch(":orderNo")
  @RequirePermission("orders.edit")
  @ApiParam({ name: "orderNo", schema: { type: "string" } })
  @ApiOperation({
    summary:
      "Change a draft order. Send the version you read: a stale one is a 409",
  })
  @ApiBody({ schema: openApiSchema(patchSalesOrderSchema) })
  @ApiOkResponse({ schema: openApiSchema(salesOrderResponseSchema) })
  async update(
    @Param("orderNo", orderNoParam) orderNo: string,
    @Body(new ZodValidationPipe(patchSalesOrderSchema))
    body: PatchSalesOrderBody,
    @Auth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return {
      data: await this.writes.update(orderNo, body, auth.user, infoOf(req)),
    };
  }

  @Post(":orderNo/void")
  @HttpCode(200)
  @RequirePermission("orders.edit")
  @ApiParam({ name: "orderNo", schema: { type: "string" } })
  @ApiOperation({
    summary: "Void a draft order, with a reason. This frees its PO number",
  })
  @ApiBody({ schema: openApiSchema(voidSalesOrderSchema) })
  @ApiOkResponse({ schema: openApiSchema(salesOrderResponseSchema) })
  async voidDraft(
    @Param("orderNo", orderNoParam) orderNo: string,
    @Body(new ZodValidationPipe(voidSalesOrderSchema))
    body: VoidSalesOrderBody,
    @Auth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return {
      data: await this.writes.voidDraft(
        orderNo,
        body,
        auth.user,
        infoOf(req, auth),
      ),
    };
  }

  @Post(":orderNo/submit")
  @HttpCode(200)
  @RequirePermission("orders.edit")
  @ApiParam({ name: "orderNo", schema: { type: "string" } })
  @ApiOperation({
    summary:
      "Submit a draft order. Send the version you read. OrderPilot cannot cancel it afterwards. A revised PO is added as a new PO version",
  })
  @ApiBody({ schema: openApiSchema(submitSalesOrderSchema) })
  @ApiOkResponse({ schema: openApiSchema(salesOrderResponseSchema) })
  async submitDraft(
    @Param("orderNo", orderNoParam) orderNo: string,
    @Body(new ZodValidationPipe(submitSalesOrderSchema))
    body: SubmitSalesOrderBody,
    @Auth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return {
      data: await this.writes.submitDraft(
        orderNo,
        body,
        auth.user,
        infoOf(req),
      ),
    };
  }
}
