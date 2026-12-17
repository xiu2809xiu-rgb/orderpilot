import Anthropic, { type APIError } from "@anthropic-ai/sdk";
import { AiProviderError } from "../domain/ai-errors.js";
import { retryAfterMsOf } from "./ai-sdk-translator.js";

// What the SDK threw, as the gateway's own error. The class and the status
// decide, never the message: a message is the vendor's wording and may change,
// and the SDK's error also holds the response body, the request and the URL,
// none of which may travel on. Only a status, a retry-after hint and a short
// code survive.

/** The retry-after header of a response: seconds or an HTTP date. */
function retryAfterOf(error: APIError, nowMs: number): number | null {
  const header = error.headers?.get("retry-after") ?? undefined;
  return retryAfterMsOf(header, nowMs);
}

/**
 * An error event in the middle of a stream has no HTTP status of its own (the
 * response was already a 200), only the type the vendor documents for it.
 */
const STATUS_OF_ERROR_TYPE: Readonly<Record<string, number>> = {
  rate_limit_error: 429,
  overloaded_error: 529,
  api_error: 500,
  timeout_error: 504,
};

export function mapAnthropicError(
  error: unknown,
  signal: AbortSignal,
  nowMs: number = Date.now(),
): unknown {
  // The gateway's own timeout and a caller's cancel arrive as an abort. The
  // gateway knows which of the two it was, so it is passed on untouched.
  if (signal.aborted || error instanceof Anthropic.APIUserAbortError) {
    return error;
  }
  if (error instanceof AiProviderError) return error;
  // The timeout class is a kind of connection error, so it is asked first.
  if (error instanceof Anthropic.APIConnectionTimeoutError) {
    return AiProviderError.timeout();
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return AiProviderError.network();
  }
  if (error instanceof Anthropic.RateLimitError) {
    return AiProviderError.fromHttpStatus(429, retryAfterOf(error, nowMs));
  }
  if (error instanceof Anthropic.APIError) {
    // The class is generic over status, headers and body; the plain form is what is read here.
    const apiError = error as APIError;
    // AuthenticationError (401), PermissionDeniedError (403), NotFoundError
    // (404, also a model the key may not use), BadRequestError (400),
    // OverloadedError (529) and InternalServerError (5xx) all arrive here with
    // their status. The retry policy retries 408, 425, 429 and 5xx only.
    const status =
      apiError.status ?? STATUS_OF_ERROR_TYPE[apiError.type ?? ""] ?? undefined;
    if (status === undefined || status < 400) {
      return AiProviderError.badResponse();
    }
    return AiProviderError.fromHttpStatus(
      status,
      retryAfterOf(apiError, nowMs),
    );
  }
  return AiProviderError.badResponse();
}
