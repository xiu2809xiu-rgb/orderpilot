import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Post,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import {
  ApiExcludeEndpoint,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import {
  AUDIT_PACK_MEDIA_TYPE,
  auditPackContentsResponseSchema,
  auditPackScopeSchema,
  type AuditPackScope,
} from "@orderpilot/shared";
import type { Request, Response } from "express";
import type { AuthContext } from "../../auth/auth-context.js";
import { Auth, RequirePermission } from "../../auth/decorators.js";
import { openApiQuery, openApiSchema } from "../../common/openapi.js";
import { ZodValidationPipe } from "../../common/zod-validation.pipe.js";
import { actorOf, requestOf } from "../documents/document-actor.js";
import { AuditPacksService } from "./audit-packs.service.js";

/**
 * Audit packs (P-94, ADR 0131). Both routes ask for `auditPacks.build` and for
 * everything that a pack shows, so the one permission alone opens nothing.
 */
@ApiTags("audit-packs")
@Controller("audit-packs")
export class AuditPacksController {
  constructor(
    @Inject(AuditPacksService) private readonly packs: AuditPacksService,
  ) {}

  @Get("contents")
  @RequirePermission(
    "auditPacks.build",
    "orders.read",
    "documents.read",
    "workflows.read",
  )
  @ApiOperation({
    summary:
      "What an audit pack of an order, a customer, a vendor or a month would hold: how many orders and files, and how many papers have no file in it and why. 404 for a number nobody has, and 409 for an order that is a draft or was voided",
  })
  @openApiQuery(auditPackScopeSchema)
  @ApiOkResponse({ schema: openApiSchema(auditPackContentsResponseSchema) })
  async contents(
    @Query(new ZodValidationPipe(auditPackScopeSchema)) scope: AuditPackScope,
    @Auth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return {
      data: await this.packs.contents(actorOf(auth), scope, requestOf(req)),
    };
  }

  /**
   * The pack itself, made while it is sent. A POST, because it writes an audit
   * row and takes the server's time: another site can then not start one, and
   * no browser fetches one ahead. Not in the OpenAPI document: the answer is
   * binary, as for the route of a document's file, whose fixed headers it has.
   */
  @Post()
  @HttpCode(200)
  @RequirePermission(
    "auditPacks.build",
    "orders.read",
    "documents.read",
    "workflows.read",
  )
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiExcludeEndpoint()
  async build(
    @Body(new ZodValidationPipe(auditPackScopeSchema)) scope: AuditPackScope,
    @Auth() auth: AuthContext,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    await this.packs.send(actorOf(auth), scope, requestOf(req), (fileName) => {
      res.status(200);
      res.setHeader("Content-Type", AUDIT_PACK_MEDIA_TYPE);
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Cache-Control", "private, no-store");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${fileName}"`,
      );
      // Helmet says same-site: the web and the API share an origin through /api.
      res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
      res.append("Content-Security-Policy", "sandbox");
      // nginx would else hold the whole pack in the web container's small memory.
      res.setHeader("X-Accel-Buffering", "no");
      return res;
    });
  }
}
