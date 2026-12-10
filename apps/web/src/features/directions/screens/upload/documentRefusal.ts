import {
  documentRefusalSchema,
  type DocumentRefusal,
} from "@orderpilot/shared";
import { ApiError } from "@/lib/api/errors";

/**
 * The refusal code the server gave for a document: `details[0].message` of the
 * one error envelope, or "too_large" for a 413, which carries no details. Null
 * for any other answer, which is worded from its error code instead.
 */
export function documentRefusalOf(error: unknown): DocumentRefusal | null {
  if (!(error instanceof ApiError)) return null;
  if (error.status === 413) return "too_large";
  const first = error.details[0];
  if (first?.path !== "document") return null;
  const parsed = documentRefusalSchema.safeParse(first.message);
  return parsed.success ? parsed.data : null;
}
