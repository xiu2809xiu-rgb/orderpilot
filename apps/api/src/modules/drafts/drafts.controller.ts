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
import { Throttle } from "@nestjs/throttler";
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnprocessableEntityResponse,
} from "@nestjs/swagger";
import {
  draftCreateSchema,
  draftDiscardSchema,
  draftListQuerySchema,
  draftListResponseSchema,
  draftParamsSchema,
  draftResponseSchema,
  draftSendSchema,
  draftUpdateSchema,
  errorEnvelopeSchema,
  type DraftCreate,
  type DraftDiscard,
  type DraftListQuery,
  type DraftSend,
  type DraftUpdate,
} from "@orderpilot/shared";
import type { AuthContext } from "../../auth/auth-context.js";
import { Auth, RequirePermission } from "../../auth/decorators.js";
import { openApiQuery, openApiSchema } from "../../common/openapi.js";
import { requestIdOf } from "../../common/request-id.js";
import { ZodValidationPipe } from "../../common/zod-validation.pipe.js";
import type { DraftCaller } from "./draft-caller.js";
import { DraftSendService } from "./draft-send.service.js";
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
 * Drafts of customer messages (P-87, ADR 0104). A draft is a record, and
 * there is no DELETE. One route sends it, to the Mailpit test inbox and
 * nowhere else: every address is on a domain reserved for tests, so no
 * customer receives anything. Reading needs `drafts.read`; making, editing and
 * discarding need `drafts.edit`; sending needs `drafts.send` as well as the
 * two.
 */
@ApiTags("Drafts")
@Controller("drafts")
@RequirePermission("drafts.read")
@ApiForbiddenResponse({
  description: "The role lacks the permission. Audited.",
  schema: envelope,
})
export class DraftsController {
  constructor(
    @Inject(DraftsService) private readonly drafts: DraftsService,
    @Inject(DraftSendService) private readonly sender: DraftSendService,
  ) {}

  @Get()
  @ApiOperation({
    summary:
      "Draft messages, newest first, optionally for one order or in one status. meta.sendingEnabled says whether sending works here",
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
      meta: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        sendingEnabled: this.sender.sendingEnabled,
      },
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
    description:
      "The order already has five open drafts, or an open request for a revised PO with today's quantities (a kind detail). Audited.",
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

  @Post(":id/send")
  @HttpCode(200)
  @RequirePermission("drafts.read", "drafts.edit", "drafts.send")
  // Ten a minute for each client address (the throttler keys on it, not on the
  // person): what it guards is a button pressed at a test inbox, and a script
  // with a stolen session (ADR 0104).
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @idParam
  @ApiOperation({
    summary:
      "Send a draft to the Mailpit test inbox only. Audited. The sent text is final",
  })
  @ApiBody({ schema: openApiSchema(draftSendSchema) })
  @ApiOkResponse({ schema: openApiSchema(draftResponseSchema) })
  @ApiBadRequestResponse({
    description:
      "The body is not just a version; or the stored recipient is not a reserved test address (a recipient detail), or a note in brackets for the writer still stands in the text (a body detail), which are audited.",
    schema: envelope,
  })
  @ApiNotFoundResponse({ schema: envelope })
  @ApiConflictResponse({
    description:
      "The version is not the current one, or the draft was already sent, or is no longer a draft.",
    schema: envelope,
  })
  @ApiUnprocessableEntityResponse({
    description:
      "The stored text holds a bank detail, a link or an amount (DRAFT_CONTENT_REFUSED). Audited.",
    schema: envelope,
  })
  @ApiTooManyRequestsResponse({
    description: "More than ten sends in a minute.",
    schema: envelope,
  })
  @ApiServiceUnavailableResponse({
    description:
      "UPSTREAM_UNAVAILABLE: the test inbox did not take the message, try again, the draft is kept. MAIL_DISABLED: sending is switched off here, do not retry.",
    schema: envelope,
  })
  async send(
    @Param(idPipe) params: { id: string },
    @Body(new ZodValidationPipe(draftSendSchema)) body: DraftSend,
    @Auth() auth: AuthContext,
    @Req() req: RequestInfo,
  ) {
    return {
      data: await this.sender.send(callerOf(auth, req), params.id, body),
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
