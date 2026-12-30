import { Controller, Get, Header, Inject, Param, Query } from "@nestjs/common";
import {
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from "@nestjs/swagger";
import {
  orderTimelineResponseSchema,
  salesFlowResponseSchema,
  trackerListSchema,
  trackerQuerySchema,
  type TrackerQuery,
} from "@orderpilot/shared";
import { z } from "zod";
import type { AuthContext } from "../../auth/auth-context.js";
import { Auth, RequirePermission } from "../../auth/decorators.js";
import { openApiQuery, openApiSchema } from "../../common/openapi.js";
import { ZodValidationPipe } from "../../common/zod-validation.pipe.js";
import { TrackerService } from "./tracker.service.js";

// The list is masked for the role of the person asking (#291), so a copy kept
// for one person must never be shown to another.
const NO_STORE = "no-store";

@ApiTags("Tracker")
@Controller("tracker")
export class TrackerController {
  constructor(
    @Inject(TrackerService) private readonly tracker: TrackerService,
  ) {}

  @Get("orders")
  @RequirePermission("tracker.read")
  @Header("Cache-Control", NO_STORE)
  @ApiOperation({
    summary:
      "The order tracker: status, owner and overdue flags, a page at a time, each order's value masked for the role asking. Mock data",
  })
  @openApiQuery(trackerQuerySchema)
  @ApiOkResponse({ schema: openApiSchema(trackerListSchema) })
  async list(
    @Query(new ZodValidationPipe(trackerQuerySchema)) query: TrackerQuery,
    @Auth() auth: AuthContext,
  ) {
    const page = await this.tracker.list(query, auth.user.role);
    return {
      data: page.items,
      meta: {
        page: page.page,
        pageSize: page.pageSize,
        total: page.total,
        mock: true as const,
      },
    };
  }

  @Get("flow")
  @RequirePermission("tracker.read")
  @ApiOperation({
    summary:
      "Open orders at each step of the sales flow, for the home page. Mock data",
  })
  @ApiOkResponse({ schema: openApiSchema(salesFlowResponseSchema) })
  async flow() {
    return { data: await this.tracker.flow(), meta: { mock: true as const } };
  }

  @Get("orders/:orderNo")
  @RequirePermission("tracker.read")
  @ApiParam({ name: "orderNo", schema: { type: "string" } })
  @ApiOperation({
    summary:
      "One order's timeline: each step and its effect, check results and master-data matches. Mock data",
  })
  @ApiOkResponse({ schema: openApiSchema(orderTimelineResponseSchema) })
  async timeline(
    @Param("orderNo", new ZodValidationPipe(z.string().min(1).max(40)))
    orderNo: string,
  ) {
    return {
      data: await this.tracker.timeline(orderNo),
      meta: { mock: true as const },
    };
  }
}
