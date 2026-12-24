import {
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Req,
} from "@nestjs/common";
import {
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from "@nestjs/swagger";
import {
  connectorKeyParamsSchema,
  connectorListResponseSchema,
  connectorResponseSchema,
} from "@orderpilot/shared";
import type { Request } from "express";
import type { AuthContext } from "../../../auth/auth-context.js";
import { Auth, RequirePermission } from "../../../auth/decorators.js";
import { openApiSchema } from "../../../common/openapi.js";
import { requestIdOf } from "../../../common/request-id.js";
import { ZodValidationPipe } from "../../../common/zod-validation.pipe.js";
import { ConnectorStatusService } from "./connector-status.service.js";

/**
 * The connectors page's two routes. Both need settings.manage, which only the
 * System admin holds by default, and neither answers with an address, a key, a
 * company or a tenant: names, a source, a health word and times only.
 */
@ApiTags("Connectors")
@Controller("connectors")
export class ConnectorsController {
  constructor(
    @Inject(ConnectorStatusService)
    private readonly status: ConnectorStatusService,
  ) {}

  @Get()
  @RequirePermission("settings.manage")
  @ApiOperation({
    summary:
      "The connector this app reads through, with its health and which records come from it",
  })
  @ApiOkResponse({ schema: openApiSchema(connectorListResponseSchema) })
  async list() {
    return { data: await this.status.list() };
  }

  @Post(":key/check")
  @HttpCode(200)
  @RequirePermission("settings.manage")
  @ApiOperation({
    summary: "Check one connector now and record what was found",
  })
  @ApiParam({
    name: "key",
    schema: { type: "string", pattern: "^[a-z][a-z0-9-]{0,39}$" },
  })
  @ApiOkResponse({ schema: openApiSchema(connectorResponseSchema) })
  async check(
    @Param(new ZodValidationPipe(connectorKeyParamsSchema))
    params: { key: string },
    @Auth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return {
      data: await this.status.check(params.key, auth.user, {
        ip: req.ip ?? null,
        traceId: requestIdOf(req),
      }),
    };
  }
}
