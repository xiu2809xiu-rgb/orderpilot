import { Controller, Get, Inject, Query } from "@nestjs/common";
import { ApiOkResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  exceptionQueueSchema,
  exceptionQuerySchema,
  type ExceptionQuery,
} from "@orderpilot/shared";
import { RequirePermission } from "../../auth/decorators.js";
import { openApiQuery, openApiSchema } from "../../common/openapi.js";
import { ZodValidationPipe } from "../../common/zod-validation.pipe.js";
import { ExceptionsService } from "./exceptions.service.js";

@ApiTags("Exceptions")
@Controller("exceptions")
export class ExceptionsController {
  constructor(
    @Inject(ExceptionsService) private readonly exceptions: ExceptionsService,
  ) {}

  @Get()
  @RequirePermission("exceptions.read")
  @ApiOperation({
    summary:
      "The exceptions queue, newest first, a page at a time. Every row is a sample until a check runs on a stored order",
  })
  @openApiQuery(exceptionQuerySchema)
  @ApiOkResponse({ schema: openApiSchema(exceptionQueueSchema) })
  list(
    @Query(new ZodValidationPipe(exceptionQuerySchema)) query: ExceptionQuery,
  ) {
    const page = this.exceptions.list(query);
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
