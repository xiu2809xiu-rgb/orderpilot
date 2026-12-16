import {
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  PayloadTooLargeException,
  Post,
  Req,
  Res,
} from "@nestjs/common";
import {
  ApiExcludeEndpoint,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from "@nestjs/swagger";
import {
  DOCUMENT_FILE_MEDIA_TYPE,
  DOCUMENT_HEADERS,
  documentFieldsResponseSchema,
  documentPagesResponseSchema,
  documentViewResponseSchema,
} from "@orderpilot/shared";
import type { Request, Response } from "express";
import type { AuthContext } from "../../auth/auth-context.js";
import { Auth, RequirePermission } from "../../auth/decorators.js";
import { AppConfig } from "../../config/app-config.js";
import { discardRest } from "../../common/discard-rest.js";
import { openApiSchema } from "../../common/openapi.js";
import {
  BodyTooLargeError,
  readBoundedBody,
} from "../../common/read-bounded-body.js";
import { actorOf, requestOf } from "./document-actor.js";
import { documentIdDoc, documentIdParams } from "./document-params.js";
import { DocumentFieldsReadService } from "./document-fields-read.service.js";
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
    @Inject(DocumentReadService) private readonly reads: DocumentReadService,
    @Inject(DocumentFileService) private readonly files: DocumentFileService,
    @Inject(DocumentFieldsReadService)
    private readonly fieldReads: DocumentFieldsReadService,
    @Inject(DocumentRetryService)
    private readonly retries: DocumentRetryService,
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
      "The fields read from one of your own documents: each one's name, value, where it is printed, how sure the reading is and why. In the order to review them, never confirmed. 403 for a role that may not see prices, 404 for someone else's document, 409 while no fields are stored",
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
    const bytes = await this.files.serve(
      actorOf(auth),
      params.id,
      requestOf(req),
    );
    res.setHeader("Content-Type", DOCUMENT_FILE_MEDIA_TYPE);
    res.setHeader("Content-Length", String(bytes.byteLength));
    res.setHeader("X-Content-Type-Options", "nosniff");
    // A file with prices stays out of the browser's disk cache: the web holds the bytes in memory for one view.
    res.setHeader("Cache-Control", "private, no-store");
    // A constant, because a stored name is a person's own words.
    res.setHeader("Content-Disposition", 'attachment; filename="document.pdf"');
    // Helmet says same-site: the web and the API share an origin through /api.
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    // A second policy beside helmet's own, which stays whole: the browser enforces both, and nothing is copied that could drift.
    res.append("Content-Security-Policy", "sandbox");
    // end(), not send(): send adds an ETag and answers 304.
    res.status(200).end(bytes);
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
