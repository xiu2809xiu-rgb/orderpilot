import { z } from "zod";
import { ConnectorError } from "../domain/system-connector.js";
import type { OperationBudget } from "../http/connector-runtime.js";
import type { JsonHttpClient } from "../http/json-client.js";
import type { TokenProvider } from "./business-central-auth.js";

/** More pages than this is a loop or a runaway, not a list. */
export const MOST_PAGES = 1000;

const NEXT_LINK = "@odata.nextLink";

/** Text for a `$filter` value: quoted, with a quote inside doubled. */
export function quoteLiteral(value: string): string {
  return `'${value.split("'").join("''")}'`;
}

/** `{apiUrl}/companies({id})/<resource>` with every dynamic part percent-encoded. */
export function resourceUrl(
  apiUrl: string,
  companyId: string,
  resource: string,
  filter?: string,
): string {
  const base = `${apiUrl}/companies(${encodeURIComponent(companyId)})/${encodeURIComponent(resource)}`;
  return filter === undefined
    ? base
    : `${base}?$filter=${encodeURIComponent(filter)}`;
}

/**
 * Whether a next link still points inside the API we were configured with. A
 * link comes from the other system's answer, so it is untrusted: the bearer
 * token is only ever sent to the same scheme, host, port and path prefix, and
 * a path that tries to climb out or hide a separator is refused. Plain string
 * checks, never a pattern built from text.
 */
export function sameApi(link: string, apiUrl: string): boolean {
  if (link.includes("\\")) return false;
  let target: URL;
  let api: URL;
  try {
    target = new URL(link);
    api = new URL(apiUrl);
  } catch {
    return false;
  }
  if (target.protocol !== api.protocol) return false;
  if (target.hostname !== api.hostname) return false;
  // `URL.port` is empty for a scheme's default, so `:443` and none compare equal.
  if (target.port !== api.port) return false;
  if (target.username !== "" || target.password !== "") return false;
  let prefix = api.pathname;
  while (prefix.endsWith("/")) prefix = prefix.slice(0, -1);
  if (!target.pathname.startsWith(`${prefix}/`)) return false;
  // The URL parser has already folded dot segments, so look at the text as sent.
  const afterScheme = link.slice(link.indexOf("://") + 3);
  const rawPath = afterScheme.split("?")[0]?.split("#")[0] ?? "";
  const lower = rawPath.toLowerCase();
  if (rawPath.includes("//")) return false;
  if (lower.includes("%2e") || lower.includes("%2f") || lower.includes("%5c")) {
    return false;
  }
  return !target.pathname.split("/").includes("..");
}

export interface PagerContext {
  readonly client: JsonHttpClient;
  readonly budget: OperationBudget;
  readonly auth: TokenProvider;
  readonly apiUrl: string;
  readonly maxRows: number;
}

/**
 * Every row of one resource, page after page in sequence. A page's rows are
 * parsed by `rowSchema` before anything else sees them, a next link that
 * leaves the API or repeats ends the read as `bad-shape`, and so does a list
 * past the row or page ceiling.
 */
export async function readAll<T>(
  firstUrl: string,
  rowSchema: z.ZodType<T>,
  ctx: PagerContext,
): Promise<T[]> {
  const pageSchema = z.object({
    value: z.array(rowSchema),
    [NEXT_LINK]: z.string().optional(),
  });
  const rows: T[] = [];
  const seen = new Set<string>();
  let url = firstUrl;
  for (let pages = 0; ; pages += 1) {
    if (pages >= MOST_PAGES) throw bad("pages: too-many");
    seen.add(new URL(url).href);
    const page: z.infer<typeof pageSchema> = await ctx.client.getJson(url, {
      headers: await ctx.auth.headers(ctx.budget),
      schema: pageSchema,
      budget: ctx.budget,
      onUnauthorized: () => ctx.auth.renew(ctx.budget),
    });
    rows.push(...page.value);
    if (rows.length > ctx.maxRows) throw bad("rows: too-many");
    const next = page[NEXT_LINK];
    if (next === undefined) return rows;
    // The bearer is never sent to a link that leaves the configured API.
    if (!sameApi(next, ctx.apiUrl)) throw bad("nextLink: other-origin");
    if (seen.has(new URL(next).href)) throw bad("nextLink: repeated");
    url = next;
  }
}

function bad(diagnostic: string): ConnectorError {
  return new ConnectorError("bad-shape", false, undefined, diagnostic);
}
