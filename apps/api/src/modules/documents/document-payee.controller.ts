import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Put,
  Req,
} from "@nestjs/common";
import { ApiBody, ApiOkResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  documentPayeeDecisionBodySchema,
  documentPayeeResponseSchema,
  type DocumentPayeeDecisionBody,
} from "@orderpilot/shared";
import type { Request } from "express";
import type { AuthContext } from "../../auth/auth-context.js";
import { Auth, RequirePermission } from "../../auth/decorators.js";
import { openApiSchema } from "../../common/openapi.js";
import { ZodValidationPipe } from "../../common/zod-validation.pipe.js";
import { actorOf, requestOf } from "./document-actor.js";
import { documentIdDoc, documentIdParams } from "./document-params.js";
import { DocumentPayeeService } from "./document-payee.service.js";

/** Who a proforma invoice asks to be paid (#633, ADR 0113). */
@ApiTags("Documents")
@Controller("documents/:id/payee")
export class DocumentPayeeController {
  constructor(
    @Inject(DocumentPayeeService) private readonly payees: DocumentPayeeService,
  ) {}

  @Get()
  @RequirePermission("documents.read")
  @documentIdDoc
  @ApiOperation({
    summary:
      "Who one of your own proforma invoices asks to be paid: whose paper it looks like, where each bank detail is printed, what a person decided, and how a vendor's details compare with the stored ones. Never a bank detail in full: the last four at most, and only for a role that may see them. 403 for a role that may not see prices, 404 for someone else's document, 409 while its type is not a proforma invoice",
  })
  @ApiOkResponse({ schema: openApiSchema(documentPayeeResponseSchema) })
  async read(
    @Param(documentIdParams) params: { id: string },
    @Auth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return {
      data: await this.payees.view(actorOf(auth), params.id, requestOf(req)),
    };
  }

  @Put()
  @HttpCode(200)
  @RequirePermission("documents.review")
  @documentIdDoc
  @ApiOperation({
    summary:
      "Decide whose paper your own proforma invoice is: Spectra's own, or a vendor's by its Business Central number, with each bank detail taken as printed, typed, or not on the paper. Confirming the document hands a vendor's details to the bank-detail check. The same decision again answers 200 and writes nothing. 400 for a vendor that does not exist, for a detail in the wrong form, and for an answer the page itself contradicts; 403 without documents.review or for a role that may not see prices; 404 for someone else's document; 409 for a stale version, a document not in review, or one that asks nobody to be paid",
  })
  @ApiBody({ schema: openApiSchema(documentPayeeDecisionBodySchema) })
  @ApiOkResponse({ schema: openApiSchema(documentPayeeResponseSchema) })
  async decide(
    @Param(documentIdParams) params: { id: string },
    @Body(new ZodValidationPipe(documentPayeeDecisionBodySchema))
    body: DocumentPayeeDecisionBody,
    @Auth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return {
      data: await this.payees.decide(
        actorOf(auth),
        params.id,
        body,
        requestOf(req),
      ),
    };
  }
}
