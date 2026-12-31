import { Injectable, type PipeTransform } from "@nestjs/common";
import type { FieldIssue } from "@orderpilot/shared";
import type { z } from "zod";
import { ValidationFailedError } from "./domain-error.js";

export type ParsedInput<T> =
  | { readonly success: true; readonly data: T }
  | { readonly success: false; readonly issues: FieldIssue[] };

/**
 * What a request brought, parsed with a zod schema. A text that holds a NUL
 * character is refused whatever the schema says of it: PostgreSQL stores no such
 * text, and its refusal would be answered as a fault of ours.
 */
export function parseInput<S extends z.ZodType>(
  schema: S,
  value: unknown,
): ParsedInput<z.output<S>> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    return { success: false, issues: toFieldIssues(parsed.error) };
  }
  const path = pathToNul(parsed.data);
  if (path === null) return { success: true, data: parsed.data };
  const message = "This holds a character that cannot be stored";
  return { success: false, issues: [{ path, message }] };
}

/** Where the first NUL character stands, as in "lines.0.itemNo", or null. */
function pathToNul(value: unknown): string | null {
  if (typeof value === "string") return value.includes("\0") ? "" : null;
  if (typeof value !== "object" || value === null) return null;
  for (const [key, inner] of Object.entries<unknown>({ ...value })) {
    const rest = pathToNul(inner);
    if (rest !== null) return rest === "" ? key : `${key}.${rest}`;
  }
  return null;
}

/**
 * Parses a body, query or param with a zod schema. Nothing crosses the
 * boundary until it has passed. Use it per argument:
 *
 *   @Query(new ZodValidationPipe(pageQuerySchema)) query: PageQuery
 *
 * The parsed value replaces the raw one, so defaults and coercions apply.
 */
@Injectable()
export class ZodValidationPipe<S extends z.ZodType> implements PipeTransform<
  unknown,
  z.output<S>
> {
  constructor(private readonly schema: S) {}

  transform(value: unknown): z.output<S> {
    const parsed = parseInput(this.schema, value);
    if (parsed.success) return parsed.data;
    throw new ValidationFailedError(parsed.issues);
  }
}

export function toFieldIssues(error: z.ZodError): FieldIssue[] {
  return error.issues.map((issue) => ({
    path: issue.path.map(String).join("."),
    message: issue.message,
  }));
}
