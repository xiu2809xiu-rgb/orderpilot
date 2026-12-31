import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  PayloadTooLargeException,
  Post,
  Put,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import {
  ApiBody,
  ApiExcludeEndpoint,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from "@nestjs/swagger";
import {
  DOCUMENT_HEADERS,
  documentConfirmationResponseSchema,
  documentChoicesResponseSchema,
  documentListQuerySchema,
  documentListSchema,
  documentDeletedResponseSchema,
  documentDecisionBodySchema,
  documentFieldDecisionBodySchema,
  documentFieldDecisionResponseSchema,
  documentFieldsResponseSchema,
  documentLineDecisionBodySchema,
  documentLineDecisionResponseSchema,
  documentPagesResponseSchema,
  documentTypeDecisionBodySchema,
  documentTypeDecisionResponseSchema,
  documentViewResponseSchema,
  type DocumentDecisionBody,
  type DocumentListQuery,
  type DocumentFieldDecisionBody,
  type DocumentLineDecisionBody,
  type DocumentTypeDecisionBody,
} from "@orderpilot/shared";
import type { Request, Response } from "express";
import type { AuthContext } from "../../auth/auth-context.js";
import { Auth, RequirePermission } from "../../auth/decorators.js";
import { AppConfig } from "../../config/app-config.js";
import { discardRest } from "../../common/discard-rest.js";
import { openApiQuery, openApiSchema } from "../../common/openapi.js";
import { ZodValidationPipe } from "../../common/zod-validation.pipe.js";
import {
  BodyTooLargeError,
  readBoundedBody,
} from "../../common/read-bounded-body.js";
import { actorOf, requestOf } from "./document-actor.js";
import {
  documentFieldDoc,
  documentFieldParams,
  documentIdDoc,
  documentIdParams,
  documentLineDoc,
  documentLineParams,
} from "./document-params.js";
import { DocumentCabinetService } from "./document-cabinet.service.js";
import { DocumentEraseService } from "./document-erase.service.js";
import { DocumentFieldsReadService } from "./document-fields-read.service.js";
import { DocumentFieldsReviewService } from "./document-fields-review.service.js";
import { DocumentFileService } from "./document-file.service.js";
import { DocumentReadService } from "./document-read.service.js";
import { DocumentRetryService } from "./document-retry.service.js";
import { DocumentUploadService } from "./document-upload.service.js";
import { toView } from "./document-view.js";
import { allowedTypeFor } from "./domain/allowed-types.js";
import { attestedFrom } from "./domain/attestation.js";
import { DocumentRefusalError } from "./domain/document-refusal.js";
import {
  cleanFileName,
  fallbackNameFor,
  nameFitsType,
} from "./domain/file-name.js";

/** A body of the largest size over a slow link: longer than a picture, and still a bound. */
const BODY_TIMEOUT_MS = 60_000;

/**
 * An average chunk of 256 bytes at least. A slow link delivers small socket reads:
 * 10 MiB sent as 1 KiB chunks reaches the handler as about 10,400 pieces, so the
 * picture default (4,096) refused files under the limit. Forty thousand small
 * chunks still cost only some tens of MB of heap.
 */
const maxChunksFor = (maxBytes: number): number => Math.ceil(maxBytes / 256);

/** What is read and thrown away after a 413, so the answer can be read: a megabyte, for five seconds. */
const DISCARD_MAX_BYTES = 1_048_576;
const DISCARD_TIMEOUT_MS = 5000;

/** The media type without its parameters, in lower case. */
function mediaTypeOf(header: string | undefined): string {
  return (header ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
}

/** The Content-Length the caller declared, when it is a plain number. */
function declaredLengthOf(header: string | undefined): number | undefined {
  if (header === undefined || !/^\d{1,12}$/.test(header)) return undefined;
  return Number(header);
}

/** A header as one string: a repeated header arrives joined, never as an array, but the type allows it. */
function headerOf(req: Request, name: string): string | undefined {
  const value = req.headers[name.toLowerCase()];
  return Array.isArray(value) ? value[0] : value;
}

/**
 * A person's own documents: sending one and reading its record back. Moves
 * bytes and headers only: the rules are in the services and the domain classes.
 */
@ApiTags("Documents")
@Controller("documents")
export class DocumentsController {
  constructor(
    @Inject(AppConfig) private readonly config: AppConfig,
    @Inject(DocumentUploadService)
    private readonly uploads: DocumentUploadService,
    @Inject(DocumentCabinetService)
    private readonly cabinet: DocumentCabinetService,
    @Inject(DocumentReadService) private readonly reads: DocumentReadService,
    @Inject(DocumentFileService) private readonly files: DocumentFileService,
    @Inject(DocumentFieldsReadService)
    private readonly fieldReads: DocumentFieldsReadService,
    @Inject(DocumentFieldsReviewService)
    private readonly reviews: DocumentFieldsReviewService,
    @Inject(DocumentRetryService)
    private readonly retries: DocumentRetryService,
    @Inject(DocumentEraseService)
    private readonly erasures: DocumentEraseService,
  ) {}

  /**
   * Stores a document. The body is the raw file (`Content-Type` the media
   * type of its kind: PDF, PNG, JPEG, XLSX or CSV, ADR 0082), read here,
   * after the guards, with its own size limit:
   * a parser registered for the whole app would read it for anyone, refused
   * callers included. Not in the OpenAPI document: nothing proves how a
   * generated client would send a raw body.
   */
  @Post()
  @HttpCode(202)
  @RequirePermission("documents.upload")
  @ApiExcludeEndpoint()
  async upload(
    @Auth() auth: AuthContext,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const actor = actorOf(auth);
    const request = requestOf(req);
    const type = allowedTypeFor(mediaTypeOf(req.headers["content-type"]));
    if (type === undefined) {
      await this.uploads.refuseBody(actor, "wrong_type", request);
      // A big body of the wrong type is still arriving: read it away so the 400 can be read.
      discardRest(req, {
        maxBytes: DISCARD_MAX_BYTES,
        timeoutMs: DISCARD_TIMEOUT_MS,
      });
      throw new DocumentRefusalError("wrong_type");
    }
    const fileName = cleanFileName(
      headerOf(req, DOCUMENT_HEADERS.fileName),
      fallbackNameFor(type),
    );
    // Before the body is read: a name that says another kind is refused
    // as cheaply as a wrong content type.
    if (!nameFitsType(fileName, type)) {
      await this.uploads.refuseBody(actor, "wrong_type", request);
      discardRest(req, {
        maxBytes: DISCARD_MAX_BYTES,
        timeoutMs: DISCARD_TIMEOUT_MS,
      });
      throw new DocumentRefusalError("wrong_type");
    }
    const maxBytes = this.config.documents.maxBytes[type.kind];
    let bytes: Buffer;
    try {
      bytes = await readBoundedBody(req, {
        maxBytes,
        timeoutMs: BODY_TIMEOUT_MS,
        maxChunks: maxChunksFor(maxBytes),
        declaredLength: declaredLengthOf(req.headers["content-length"]),
      });
    } catch (error) {
      if (error instanceof BodyTooLargeError) {
        await this.uploads.refuseBody(actor, "too_large", request);
        // The rest of the body is not wanted, but a client still sending must be able to read the 413.
        discardRest(req, {
          maxBytes: DISCARD_MAX_BYTES,
          timeoutMs: DISCARD_TIMEOUT_MS,
        });
        throw new PayloadTooLargeException();
      }
      await this.uploads.refuseBody(actor, "interrupted", request);
      throw new DocumentRefusalError("interrupted");
    }
    try {
      const result = await this.uploads.upload({
        actor,
        bytes,
        type,
        fileName,
        attested: attestedFrom(
          headerOf(req, DOCUMENT_HEADERS.syntheticAttested),
        ),
        request,
      });
      // A duplicate stored nothing: 200 says so, 202 is for a document just accepted.
      if (result.duplicate) res.status(200);
      return {
        data: { ...toView(result.document), duplicate: result.duplicate },
      };
    } catch (error) {
      if (
        error instanceof DocumentRefusalError &&
        error.retryAfterSeconds !== null
      ) {
        res.setHeader("Retry-After", String(error.retryAfterSeconds));
      }
      throw error;
    }
  }

  @Get()
  @RequirePermission("documents.read")
  @ApiOperation({
    summary:
      "Your own documents, newest first, a page at a time, each with what is filed about it: its type, company, numbers, date, amount, order and who stored it. The search looks in the file name, the company, the numbers, the type, the order and the part numbers, never in the amount or the text of a page. When nothing that the filters let through holds what was typed, it answers what comes close, the closest first, and says so. An amount is masked for a role that sees no prices. Someone else's are never listed, and neither is a deleted upload",
  })
  @openApiQuery(documentListQuerySchema)
  @ApiOkResponse({ schema: openApiSchema(documentListSchema) })
  async list(
    @Query(new ZodValidationPipe(documentListQuerySchema))
    query: DocumentListQuery,
    @Auth() auth: AuthContext,
  ) {
    return this.cabinet.list(actorOf(auth), query);
  }

  /** Before ":id", which would take the word for an id. */
  @Get("filters")
  @RequirePermission("documents.read")
  @ApiOperation({
    summary:
      "What the filters of your own documents can offer: the companies and PO numbers filed for them, the 200 most recent of each at most, and the roles of the people who stored them",
  })
  @ApiOkResponse({ schema: openApiSchema(documentChoicesResponseSchema) })
  async filters(@Auth() auth: AuthContext) {
    return { data: await this.cabinet.choices(actorOf(auth)) };
  }

  @Get(":id")
  @RequirePermission("documents.read")
  @documentIdDoc
  @ApiOperation({
    summary:
      "One of your own documents: its name, size, a short fingerprint, its state, the steps it went through with their times, what reading found and why it stopped. Someone else's answers 404, as an unknown id does",
  })
  @ApiOkResponse({ schema: openApiSchema(documentViewResponseSchema) })
  async read(
    @Param(documentIdParams) params: { id: string },
    @Auth() auth: AuthContext,
  ) {
    return { data: await this.reads.read(actorOf(auth), params.id) };
  }

  @Get(":id/pages")
  @RequirePermission("documents.read")
  @documentIdDoc
  @ApiOperation({
    summary:
      "The pages of one of your own documents once it is read: each page's size, and for each piece of text its id, box, size and flags. Never the words. 409 while it is not read",
  })
  @ApiOkResponse({ schema: openApiSchema(documentPagesResponseSchema) })
  async pages(
    @Param(documentIdParams) params: { id: string },
    @Auth() auth: AuthContext,
  ) {
    return { data: await this.reads.pages(actorOf(auth), params.id) };
  }

  @Get(":id/fields")
  @RequirePermission("documents.read")
  @documentIdDoc
  @ApiOperation({
    summary:
      "The fields read from one of your own documents: each one's name, value, where it is printed, how sure the reading is and why, and what a person decided about it. In the order to review them. 403 for a role that may not see prices, 404 for someone else's document, 409 while no fields are stored",
  })
  @ApiOkResponse({ schema: openApiSchema(documentFieldsResponseSchema) })
  async fields(
    @Param(documentIdParams) params: { id: string },
    @Auth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return {
      data: await this.fieldReads.fields(
        actorOf(auth),
        params.id,
        requestOf(req),
      ),
    };
  }

  @Put(":id/fields/:fieldId/review")
  @HttpCode(200)
  @RequirePermission("documents.review")
  @documentIdDoc
  @documentFieldDoc
  @ApiOperation({
    summary:
      "Confirm, correct or reopen one field of your own document. Each decision names the fieldVersion it saw and is idempotent per version: the same call again answers 200 and writes nothing, and so does reopening a field nobody decided. A hidden-text field cannot be confirmed, only typed. 400 for a value that is refused (the code is in details), 403 without documents.review or for a role that may not see prices, 404 for someone else's document or an unknown field, 409 for a stale version or a document not in review",
  })
  @ApiBody({ schema: openApiSchema(documentFieldDecisionBodySchema) })
  @ApiOkResponse({ schema: openApiSchema(documentFieldDecisionResponseSchema) })
  async decideField(
    @Param(documentFieldParams) params: { id: string; fieldId: string },
    @Body(new ZodValidationPipe(documentFieldDecisionBodySchema))
    body: DocumentFieldDecisionBody,
    @Auth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return {
      data: await this.reviews.decideField(
        actorOf(auth),
        params.id,
        params.fieldId,
        body,
        requestOf(req),
      ),
    };
  }

  @Put(":id/lines/:lineIndex/review")
  @HttpCode(200)
  @RequirePermission("documents.review")
  @documentIdDoc
  @documentLineDoc
  @ApiOperation({
    summary:
      "Mark a whole line of your own document as not a line, or keep it again. A dropped line is out of the required fields and the checks of the PO. A line already as asked answers 200 and writes nothing, whatever documentVersion the caller saw. 404 for an unknown line, 409 for a stale version or a document not in review",
  })
  @ApiBody({ schema: openApiSchema(documentLineDecisionBodySchema) })
  @ApiOkResponse({ schema: openApiSchema(documentLineDecisionResponseSchema) })
  async decideLine(
    @Param(documentLineParams) params: { id: string; lineIndex: number },
    @Body(new ZodValidationPipe(documentLineDecisionBodySchema))
    body: DocumentLineDecisionBody,
    @Auth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return {
      data: await this.reviews.decideLine(
        actorOf(auth),
        params.id,
        params.lineIndex,
        body,
        requestOf(req),
      ),
    };
  }

  @Put(":id/type")
  @HttpCode(200)
  @RequirePermission("documents.review")
  @documentIdDoc
  @ApiOperation({
    summary:
      "Confirm, choose or change the type of your own document, which the AI read as a draft. Confirm takes the AI's type once; change chooses one of the seven, the AI's own included. A type read from hidden or instruction-like text cannot be confirmed, only chosen (400 with must_be_chosen). A customer PO decision for a document whose fields were never read starts reading them, once. The same decision again answers 200 and writes nothing. 403 without documents.review or for a role that may not see prices, 404 for someone else's document, 409 for a stale version, a document not in review, or one read before its type was (not_classified)",
  })
  @ApiBody({ schema: openApiSchema(documentTypeDecisionBodySchema) })
  @ApiOkResponse({ schema: openApiSchema(documentTypeDecisionResponseSchema) })
  async decideType(
    @Param(documentIdParams) params: { id: string },
    @Body(new ZodValidationPipe(documentTypeDecisionBodySchema))
    body: DocumentTypeDecisionBody,
    @Auth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return {
      data: await this.reviews.decideType(
        actorOf(auth),
        params.id,
        body,
        requestOf(req),
      ),
    };
  }

  @Post(":id/confirm")
  @HttpCode(200)
  @RequirePermission("documents.review")
  @documentIdDoc
  @ApiOperation({
    summary:
      "Confirm your own document: its type must be decided first (409 type_left), every field of a type read now that needs a person must be decided, and the clear ones are confirmed as read. A decided type no reader reads yet has no fields to decide, and a decided type whose fields were not read as it is refused (409 not_read_as_type). Idempotent: a document already confirmed by you at the next version answers 200. 409 with type_left, not_read_as_type, fields_left (the field ids as paths), warning_blocks_confirm, stale or not_in_review",
  })
  @ApiBody({ schema: openApiSchema(documentDecisionBodySchema) })
  @ApiOkResponse({ schema: openApiSchema(documentConfirmationResponseSchema) })
  async confirm(
    @Param(documentIdParams) params: { id: string },
    @Body(new ZodValidationPipe(documentDecisionBodySchema))
    body: DocumentDecisionBody,
    @Auth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return {
      data: await this.reviews.confirm(
        actorOf(auth),
        params.id,
        body.documentVersion,
        requestOf(req),
      ),
    };
  }

  @Post(":id/reopen")
  @HttpCode(200)
  @RequirePermission("documents.review")
  @documentIdDoc
  @ApiOperation({
    summary:
      "Take your own confirmed document back to review, until an order is made from it. 409 for a stale version, a document that is not confirmed, or when the same file was sent again meanwhile",
  })
  @ApiBody({ schema: openApiSchema(documentDecisionBodySchema) })
  @ApiOkResponse({ schema: openApiSchema(documentConfirmationResponseSchema) })
  async reopen(
    @Param(documentIdParams) params: { id: string },
    @Body(new ZodValidationPipe(documentDecisionBodySchema))
    body: DocumentDecisionBody,
    @Auth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return {
      data: await this.reviews.reopen(
        actorOf(auth),
        params.id,
        body.documentVersion,
        requestOf(req),
      ),
    };
  }

  /**
   * The stored PDF, for the browser to draw. Not in the OpenAPI document: the
   * answer is binary, as for the picture image route. Every header is fixed:
   * the type, the download name and the policies never come from the object,
   * the request or the person's file name.
   */
  @Get(":id/file")
  @RequirePermission("documents.read")
  @documentIdDoc
  @ApiExcludeEndpoint()
  async file(
    @Param(documentIdParams) params: { id: string },
    @Auth() auth: AuthContext,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const { bytes, mediaType, downloadName } = await this.files.serve(
      actorOf(auth),
      params.id,
      requestOf(req),
    );
    res.setHeader("Content-Type", mediaType);
    res.setHeader("Content-Length", String(bytes.byteLength));
    res.setHeader("X-Content-Type-Options", "nosniff");
    // A file with prices stays out of the browser's disk cache: the web holds the bytes in memory for one view.
    res.setHeader("Cache-Control", "private, no-store");
    // A constant, because a stored name is a person's own words.
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${downloadName}"`,
    );
    // Helmet says same-site: the web and the API share an origin through /api.
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    // A second policy beside helmet's own, which stays whole: the browser enforces both, and nothing is copied that could drift.
    res.append("Content-Security-Policy", "sandbox");
    // end(), not send(): send adds an ETag and answers 304.
    res.status(200).end(bytes);
  }

  /**
   * Deletes your own upload: its file, its text and what the AI read from it go
   * at once, and the record that it was uploaded goes a day later (ADR 0090).
   * The reason is never taken from the request: this route always deletes as
   * the person.
   */
  @Delete(":id")
  @HttpCode(200)
  @RequirePermission("documents.delete")
  @documentIdDoc
  @ApiOperation({
    summary:
      "Delete your own upload. Answers 200 again for an upload already deleted. 404 for someone else's upload or an unknown id, 409 with document_confirmed for a confirmed document (reopen it first)",
  })
  @ApiOkResponse({ schema: openApiSchema(documentDeletedResponseSchema) })
  async remove(
    @Param(documentIdParams) params: { id: string },
    @Auth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return {
      data: await this.erasures.deleteOwn(
        actorOf(auth),
        params.id,
        requestOf(req),
      ),
    };
  }

  @Post(":id/retry")
  @HttpCode(202)
  @RequirePermission("documents.upload")
  @documentIdDoc
  @ApiOperation({
    summary:
      "Reads a failed document again, at most three times a document. Only its uploader may. 409 for a document that did not fail, or has used its retries",
  })
  @ApiOkResponse({ schema: openApiSchema(documentViewResponseSchema) })
  async retry(
    @Param(documentIdParams) params: { id: string },
    @Auth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return {
      data: await this.retries.retry(actorOf(auth), params.id, requestOf(req)),
    };
  }
}
