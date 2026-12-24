/**
 * An error in the shape API v2.0 answers with: `{ error: { code, message } }`.
 * Business Central's own codes are used where we know them. The template's
 * `{ error: { code, message, details, traceId } }` is kept only for a route
 * the mock does not have at all (server.ts), as the template does.
 */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    /** For a 405: the methods the resource does take, sent as the `Allow` header. */
    readonly allow?: string,
  ) {
    super(message);
  }
}

export const badRequest = (message: string): ApiError =>
  new ApiError(400, "BadRequest", message);

export const notFound = (message: string): ApiError =>
  new ApiError(404, "Request_ResourceNotFound", message);

export const unauthorised = (message: string): ApiError =>
  new ApiError(401, "Authentication_InvalidCredentials", message);
