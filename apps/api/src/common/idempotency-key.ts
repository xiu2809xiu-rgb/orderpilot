import { createParamDecorator, type ExecutionContext } from "@nestjs/common";
import { ApiHeader } from "@nestjs/swagger";
import {
  IDEMPOTENCY_KEY_HEADER,
  IDEMPOTENCY_KEY_PATTERN,
  idempotencyKeySchema,
} from "@orderpilot/shared";
import type { Request } from "express";
import { ZodValidationPipe } from "./zod-validation.pipe.js";

/** The request's Idempotency-Key, undefined when it brings none. Node lower-cases header names. */
const headerOf = createParamDecorator(
  (_data: unknown, context: ExecutionContext): unknown =>
    context.switchToHttp().getRequest<Request>().headers[
      IDEMPOTENCY_KEY_HEADER.toLowerCase()
    ],
);

/**
 * The key of a route that must have one: a request without it, or with text
 * that is no key, is a 400 before anything runs. For a route that makes
 * something whose repeat nothing else would give away.
 */
export const RequiredIdempotencyKey = (): ParameterDecorator =>
  headerOf(new ZodValidationPipe(idempotencyKeySchema));

/** Names the header in the API document. */
export const ApiRequiredIdempotencyKey = (): MethodDecorator =>
  ApiHeader({
    name: IDEMPOTENCY_KEY_HEADER,
    required: true,
    description:
      "A new key for each new record, such as a UUID. The same key again gets the record that it made the first time, and makes no second one. Keys are per person. The same key with another body is refused with 409.",
    schema: {
      type: "string",
      pattern: IDEMPOTENCY_KEY_PATTERN.source,
      example: "6f1c2a8e-0b7d-4c5e-9a31-2d4f8b6e7c10",
    },
  });
