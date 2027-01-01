import {
  Body,
  Controller,
  Get,
  Header,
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
  createSprSchema,
  patchSprSchema,
  sprDraftResponseSchema,
  sprListSchema,
  sprNumberSchema,
  sprQuerySchema,
  voidSprSchema,
  type CreateSprBody,
  type PatchSprBody,
  type SprQuery,
  type VoidSprBody,
} from "@orderpilot/shared";
import type { Request } from "express";
import type { AuthContext } from "../../auth/auth-context.js";
import { Auth, RequirePermission } from "../../auth/decorators.js";
import {
  ApiRequiredIdempotencyKey,
  RequiredIdempotencyKey,
} from "../../common/idempotency-key.js";
import { openApiQuery, openApiSchema } from "../../common/openapi.js";
import { requestIdOf } from "../../common/request-id.js";
import { ZodValidationPipe } from "../../common/zod-validation.pipe.js";
import { SprDraftsService, type SprWriter } from "./spr-drafts.service.js";
import { SprsService } from "./sprs.service.js";

const recordNoParam = new ZodValidationPipe(sprNumberSchema);
const ApiRecordNo = (): MethodDecorator =>
  ApiParam({
    name: "recordNo",
    schema: { type: "string", example: "SPR-20270101-0001" },
  });

const writerOf = (auth: AuthContext, req: Request): SprWriter => ({
  user: auth.user,
  ip: req.ip ?? null,
  traceId: requestIdOf(req),
});

/**
 * Reads need `spr.read`. A write names `spr.raise` on its handler, which wins
 * over the class's, so a role that can only read is refused there. What an
 * answer shows hangs on the role, so nothing on the way keeps one.
 */
@ApiTags("SPRs")
@Controller("sprs")
@RequirePermission("spr.read")
export class SprsController {
  constructor(
    @Inject(SprsService) private readonly sprs: SprsService,
    @Inject(SprDraftsService) private readonly drafts: SprDraftsService,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  @ApiOperation({
    summary:
      "Every SPR, where it stands, who holds it and since when, a page at a time. Amounts are masked by role. What is stored is a draft or a void one, until a draft can be submitted. The rest are samples",
  })
  @openApiQuery(sprQuerySchema)
  @ApiOkResponse({ schema: openApiSchema(sprListSchema) })
  async list(
    @Query(new ZodValidationPipe(sprQuerySchema)) query: SprQuery,
    @Auth() auth: AuthContext,
  ) {
    const { items, ...page } = await this.sprs.list(query, auth.user.role);
    return { data: items, meta: { ...page, mock: query.source !== "stored" } };
  }

  @Get(":recordNo")
  @Header("Cache-Control", "no-store")
  @ApiRecordNo()
  @ApiOperation({
    summary:
      "One draft of an SPR, or one that was voided, with the stock it is raised from. Its cost and its amount are masked by role. A sample is not found here",
  })
  @ApiOkResponse({ schema: openApiSchema(sprDraftResponseSchema) })
  async one(
    @Param("recordNo", recordNoParam) recordNo: string,
    @Auth() auth: AuthContext,
  ) {
    return { data: await this.sprs.one(recordNo, auth.user.role) };
  }

  @Post()
  @RequirePermission("spr.raise")
  @Header("Cache-Control", "no-store")
  @ApiRequiredIdempotencyKey()
  @ApiOperation({
    summary:
      "Start the draft of an SPR for one item. The server reads the stock that it is raised from, and the cost when none is sent. It goes to nobody",
  })
  @ApiBody({ schema: openApiSchema(createSprSchema) })
  @ApiCreatedResponse({ schema: openApiSchema(sprDraftResponseSchema) })
  async create(
    @RequiredIdempotencyKey() key: string,
    @Body(new ZodValidationPipe(createSprSchema)) body: CreateSprBody,
    @Auth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return { data: await this.drafts.create(body, writerOf(auth, req), key) };
  }

  @Patch(":recordNo")
  @RequirePermission("spr.raise")
  @Header("Cache-Control", "no-store")
  @ApiRecordNo()
  @ApiOperation({
    summary:
      "Change a draft. Every save reads the stock again. Send the version you read: a stale one is a 409",
  })
  @ApiBody({ schema: openApiSchema(patchSprSchema) })
  @ApiOkResponse({ schema: openApiSchema(sprDraftResponseSchema) })
  async update(
    @Param("recordNo", recordNoParam) recordNo: string,
    @Body(new ZodValidationPipe(patchSprSchema)) body: PatchSprBody,
    @Auth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return {
      data: await this.drafts.update(recordNo, body, writerOf(auth, req)),
    };
  }

  @Post(":recordNo/void")
  @HttpCode(200)
  @RequirePermission("spr.raise")
  @Header("Cache-Control", "no-store")
  @ApiRecordNo()
  @ApiOperation({ summary: "Void a draft, with a reason. It keeps its number" })
  @ApiBody({ schema: openApiSchema(voidSprSchema) })
  @ApiOkResponse({ schema: openApiSchema(sprDraftResponseSchema) })
  async voidDraft(
    @Param("recordNo", recordNoParam) recordNo: string,
    @Body(new ZodValidationPipe(voidSprSchema)) body: VoidSprBody,
    @Auth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return {
      data: await this.drafts.voidDraft(recordNo, body, writerOf(auth, req)),
    };
  }
}
