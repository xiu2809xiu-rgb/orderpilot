import { Controller, Get, Header, Inject, Query } from "@nestjs/common";
import { ApiOkResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  exceptionQueueSchema,
  exceptionQuerySchema,
  type ExceptionQuery,
} from "@orderpilot/shared";
import type { AuthContext } from "../../auth/auth-context.js";
import { Auth, RequirePermission } from "../../auth/decorators.js";
import { openApiQuery, openApiSchema } from "../../common/openapi.js";
import { ZodValidationPipe } from "../../common/zod-validation.pipe.js";
import { ExceptionsService } from "./exceptions.service.js";

// The queue is masked for the role of the person asking (#291), so a copy
// kept for one person must never be shown to another.
const NO_STORE = "no-store";

@ApiTags("Exceptions")
@Controller("exceptions")
export class ExceptionsController {
  constructor(
    @Inject(ExceptionsService) private readonly exceptions: ExceptionsService,
  ) {}

  @Get()
  @RequirePermission("exceptions.read")
  @Header("Cache-Control", NO_STORE)
  @ApiOperation({
    summary:
      "The exceptions queue, newest first, a page at a time, a price check's values masked for the role asking. Every row is a sample until a check runs on a stored order",
  })
  @openApiQuery(exceptionQuerySchema)
  @ApiOkResponse({ schema: openApiSchema(exceptionQueueSchema) })
  list(
    @Query(new ZodValidationPipe(exceptionQuerySchema)) query: ExceptionQuery,
    @Auth() auth: AuthContext,
  ) {
    const page = this.exceptions.list(query, auth.user.role);
    return {
      data: page.items,
      meta: {
        page: page.page,
        pageSize: page.pageSize,
        total: page.total,
        samples: page.samples,
        mock: query.source !== "stored",
      },
    };
  }
}
