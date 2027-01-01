import { Controller, Get, Header, Inject, Query } from "@nestjs/common";
import { ApiOkResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  sprListSchema,
  sprQuerySchema,
  type SprQuery,
} from "@orderpilot/shared";
import type { AuthContext } from "../../auth/auth-context.js";
import { Auth, RequirePermission } from "../../auth/decorators.js";
import { openApiQuery, openApiSchema } from "../../common/openapi.js";
import { ZodValidationPipe } from "../../common/zod-validation.pipe.js";
import { SprsService } from "./sprs.service.js";

@ApiTags("SPRs")
@Controller("sprs")
@RequirePermission("spr.read")
export class SprsController {
  constructor(@Inject(SprsService) private readonly sprs: SprsService) {}

  @Get()
  // What it shows hangs on the role, so nothing between here and the page keeps it.
  @Header("Cache-Control", "no-store")
  @ApiOperation({
    summary:
      "Every SPR, where it stands, who holds it and since when, a page at a time. Amounts are masked by role. Every row is a sample until a person can raise an SPR from stock",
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
}
