import { Controller, Get, Inject, Req, Res } from "@nestjs/common";
import { ApiExcludeEndpoint } from "@nestjs/swagger";
import type { Request, Response } from "express";
import type { AuthContext } from "../auth/auth-context.js";
import { Auth, Authenticated } from "../auth/decorators.js";
import { LiveStreams, STREAM_HEADERS } from "./live-streams.js";

/**
 * GET /live: which lists have changed, told to an open page as it happens
 * (ADR 0111). Every signed-in person may open it, and is told only of the
 * lists the role may read. The answer never ends by itself, so it is not in
 * the OpenAPI document: a generated hook would wait for it for ever.
 */
@Controller("live")
export class LiveController {
  constructor(@Inject(LiveStreams) private readonly streams: LiveStreams) {}

  @Get()
  @Authenticated()
  @ApiExcludeEndpoint()
  async open(
    @Auth() auth: AuthContext,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    if (req.method === "HEAD") {
      // Express sends HEAD here too, and it has to end.
      res.set(STREAM_HEADERS).end();
    } else {
      await this.streams.open(auth, res);
    }
  }
}
