import { ApiParam } from "@nestjs/swagger";
import { z } from "zod";
import { ZodValidationPipe } from "../../common/zod-validation.pipe.js";

/** The `:id` of a document route: a uuid. */
export const documentIdParams = new ZodValidationPipe(
  z.object({ id: z.uuid() }),
);

/** Documents the same `:id` in the OpenAPI document. */
export const documentIdDoc = ApiParam({
  name: "id",
  schema: { type: "string", format: "uuid" },
});

/**
 * The `:id` and `:fieldId` of a field decision. Any short text is a field id:
 * whether it names a field is for the service to say, with the same 404 as an
 * unknown document, so nothing here tells a real id from a made-up one.
 */
export const documentFieldParams = new ZodValidationPipe(
  z.object({ id: z.uuid(), fieldId: z.string().min(1).max(64) }),
);

export const documentFieldDoc = ApiParam({
  name: "fieldId",
  description: 'A field id such as "poNumber" or "lines.unitPrice[0]".',
  schema: { type: "string" },
});

/** The `:id` and `:lineIndex` of a line decision: a whole number from 0. */
export const documentLineParams = new ZodValidationPipe(
  z.object({
    id: z.uuid(),
    lineIndex: z
      .string()
      .regex(/^\d{1,3}$/)
      .transform(Number),
  }),
);

export const documentLineDoc = ApiParam({
  name: "lineIndex",
  description: "The line's number from 0.",
  schema: { type: "integer", minimum: 0 },
});
