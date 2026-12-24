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
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from "@nestjs/swagger";
import {
  draftCreateSchema,
  draftDiscardSchema,
  draftListQuerySchema,
  draftListResponseSchema,
  draftParamsSchema,
  draftResponseSchema,
  draftUpdateSchema,
  errorEnvelopeSchema,
  type DraftCreate,
  type DraftDiscard,
  type DraftListQuery,
  type DraftUpdate,
} from "@orderpilot/shared";
import type { AuthContext } from "../../auth/auth-context.js";
import { Auth, RequirePermission } from "../../auth/decorators.js";
import { openApiQuery, openApiSchema } from "../../common/openapi.js";
import { requestIdOf } from "../../common/request-id.js";
import { ZodValidationPipe } from "../../common/zod-validation.pipe.js";
import type { DraftCaller } from "./draft-caller.js";
import { DraftsService } from "./drafts.service.js";

const idParam = ApiParam({
  name: "id",
  schema: { type: "string", format: "uuid" },
});
const idPipe = new ZodValidationPipe(draftParamsSchema);

interface RequestInfo {
  readonly id?: unknown;
  readonly ip?: string;
}

function callerOf(auth: AuthContext, req: RequestInfo): DraftCaller {
  return {
    userId: auth.user.id,
    role: auth.user.role,
    requestId: requestIdOf(req),
    ip: req.ip ?? null,
  };
}

const envelope = openApiSchema(errorEnvelopeSchema);

/**
 * Drafts of customer messages (P-87, ADR 0104). A draft is only a record: no
 * route here sends anything and there is no DELETE. Every address is on a
 * domain reserved for tests, so no customer receives anything. Reading needs
 * `drafts.read`; making, editing and discarding need `drafts.edit`.
 */
@ApiTags("Drafts")
@Controller("drafts")
@RequirePermission("drafts.read")
@ApiForbiddenResponse({
  description: "The role lacks the permission. Audited.",
  schema: envelope,
})
export class DraftsController {
  constructor(@Inject(DraftsService) private readonly drafts: DraftsService) {}

  @Get()
  @ApiOperation({
    summary:
      "Draft messages, newest first, optionally for one order or in one status",
  })
  @openApiQuery(draftListQuerySchema)
  @ApiOkResponse({ schema: openApiSchema(draftListResponseSchema) })
  @ApiNotFoundResponse({
    description: "The order named by subjectNo is unknown or cannot be opened.",
    schema: envelope,
  })
  async list(
    @Query(new ZodValidationPipe(draftListQuerySchema)) query: DraftListQuery,
    @Auth() auth: AuthContext,
    @Req() req: RequestInfo,
  ) {
    const { items, total } = await this.drafts.list(callerOf(auth, req), query);
    return {
      data: items,
      meta: { page: query.page, pageSize: query.pageSize, total },
    };
  }

  @Get(":id")
  @idParam
  @ApiOperation({ summary: "One draft" })
  @ApiOkResponse({ schema: openApiSchema(draftResponseSchema) })
  @ApiNotFoundResponse({
    description:
      "An unknown id and a draft of an order the person cannot open answer the same.",
    schema: envelope,
  })
  async read(
    @Param(idPipe) params: { id: string },
    @Auth() auth: AuthContext,
    @Req() req: RequestInfo,
  ) {
    return { data: await this.drafts.read(callerOf(auth, req), params.id) };
  }

  @Post()
  @RequirePermission("drafts.read", "drafts.edit", "orders.read")
  @ApiOperation({
    summary:
      "Start a draft for an order, written from a starter by a person or drafted by the AI. Audited. Nothing is sent",
  })
  @ApiBody({ schema: openApiSchema(draftCreateSchema) })
  @ApiCreatedResponse({ schema: openApiSchema(draftResponseSchema) })
  @ApiNotFoundResponse({ schema: envelope })
  @ApiConflictResponse({
    description: "The order already has five open drafts.",
    schema: envelope,
  })
  @ApiUnprocessableEntityResponse({
    description:
      "The kind or the subject has no draft yet (DRAFT_NOT_AVAILABLE), or the drafted text holds a link, an amount or a bank detail (DRAFT_CONTENT_REFUSED). Audited.",
    schema: envelope,
  })
  async create(
    @Body(new ZodValidationPipe(draftCreateSchema)) body: DraftCreate,
    @Auth() auth: AuthContext,
    @Req() req: RequestInfo,
  ) {
    return { data: await this.drafts.create(callerOf(auth, req), body) };
  }

  @Patch(":id")
  @RequirePermission("drafts.read", "drafts.edit")
  @idParam
  @ApiOperation({
    summary:
      "Edit the recipient, the subject or the text, at the version the person saw. Audited",
  })
  @ApiBody({ schema: openApiSchema(draftUpdateSchema) })
  @ApiOkResponse({ schema: openApiSchema(draftResponseSchema) })
  @ApiNotFoundResponse({ schema: envelope })
  @ApiConflictResponse({
    description: "The version is not the current one, or the draft has ended.",
    schema: envelope,
  })
  @ApiUnprocessableEntityResponse({
    description: "The text holds a bank detail (DRAFT_CONTENT_REFUSED).",
    schema: envelope,
  })
  async update(
    @Param(idPipe) params: { id: string },
    @Body(new ZodValidationPipe(draftUpdateSchema)) body: DraftUpdate,
    @Auth() auth: AuthContext,
    @Req() req: RequestInfo,
  ) {
    return {
      data: await this.drafts.update(callerOf(auth, req), params.id, body),
    };
  }

  @Post(":id/discard")
  @HttpCode(200)
  @RequirePermission("drafts.read", "drafts.edit")
  @idParam
  @ApiOperation({
    summary: "Discard a draft. It is kept, never deleted. Audited",
  })
  @ApiBody({ schema: openApiSchema(draftDiscardSchema) })
  @ApiOkResponse({ schema: openApiSchema(draftResponseSchema) })
  @ApiNotFoundResponse({ schema: envelope })
  @ApiConflictResponse({
    description:
      "The version is not the current one, or the draft was already sent or discarded.",
    schema: envelope,
  })
  async discard(
    @Param(idPipe) params: { id: string },
    @Body(new ZodValidationPipe(draftDiscardSchema)) body: DraftDiscard,
    @Auth() auth: AuthContext,
    @Req() req: RequestInfo,
  ) {
    return {
      data: await this.drafts.discard(callerOf(auth, req), params.id, body),
    };
  }
}
