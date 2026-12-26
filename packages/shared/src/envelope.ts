import { z } from "zod";

export const pageMetaSchema = z.object({
  page: z.int().min(1),
  pageSize: z.int().min(1).max(200),
  total: z.int().min(0),
});
export type PageMeta = z.infer<typeof pageMetaSchema>;

/** `{ data }` for one record. */
export function dataEnvelope<T extends z.ZodType>(data: T) {
  return z.object({ data });
}

/** `{ data, meta }` for a page of records. */
export function pageEnvelope<T extends z.ZodType>(item: T) {
  return z.object({ data: z.array(item), meta: pageMetaSchema });
}

/**
 * `{ data, meta }` for a page of a list that holds stored records and the
 * demo's samples. `total` counts what the request asked for. `samples` says how
 * many samples match the same filters, on this page or not, so a screen can
 * name them and never add them to the number people work from.
 */
export function mixedPageEnvelope<T extends z.ZodType>(item: T) {
  return z.object({
    data: z.array(item),
    meta: pageMetaSchema.extend({
      /** False when the request asked for stored records only. */
      mock: z.boolean(),
      samples: z.int().min(0),
    }),
  });
}

/** The last page a request may name: a skip beyond this only strains the database. */
export const MAX_PAGE = 100_000;

export const pageQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(MAX_PAGE).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(25),
});
export type PageQuery = z.infer<typeof pageQuerySchema>;
