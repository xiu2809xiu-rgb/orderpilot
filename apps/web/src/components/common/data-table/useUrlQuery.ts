import { MAX_PAGE } from "@orderpilot/shared";
import { useCallback, useMemo } from "react";
import { useSearchParams } from "react-router";
import {
  DEFAULT_QUERY,
  type TableFilters,
  type TableQuery,
  type TableSort,
} from "./types";

/**
 * What one filter takes: a list of values, null for any text, "date" for a day
 * written as 2026-11-30, or a pattern that the text has to hold, for an API that
 * refuses any other.
 */
export type FilterRule = readonly string[] | null | "date" | RegExp;

/**
 * The filters a list accepts, each with its rule. A plain list of names means
 * "any text" for each.
 */
export type FilterSpec =
  Readonly<Record<string, FilterRule>> | readonly string[];

/** The two filters behind a date range named `id`: `idFrom` and `idTo`. */
export function rangeIds(id: string): readonly [string, string] {
  return [`${id}From`, `${id}To`];
}

/** The rules for a date range filter, to spread into a list's spec. */
export function rangeSpec(id: string): Record<string, "date"> {
  const [from, to] = rangeIds(id);
  return { [from]: "date", [to]: "date" };
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A real calendar day: 2026-02-30 is refused by the API, so it is dropped here. */
export function isDay(value: string): boolean {
  if (!DAY.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

// The ids a list's URL hook accepts, found from its setter. A list page uses it
// to tell a developer at once that a filter it draws would do nothing.
const URL_IDS = new WeakMap<object, ReadonlySet<string>>();

/** The filter ids `useUrlQuery` carries for this setter, or undefined for any other. */
export function urlFilterIds(
  setQuery: unknown,
): ReadonlySet<string> | undefined {
  return typeof setQuery === "function" ? URL_IDS.get(setQuery) : undefined;
}

/** The API refuses a page size over this: a hand-edited address must not reach it. */
export const MAX_PAGE_SIZE = 200;

/** What the master data, tracker and exceptions endpoints take for search. */
export const MAX_SEARCH_LENGTH = 100;
/** What they take for a text filter, unless a list says otherwise. */
export const MAX_FILTER_LENGTH = 60;

export interface UrlQueryOptions {
  /** The page size when the address does not say, or says something the API refuses. */
  pageSize?: number;
  /** Longest search the API takes. Longer text in the address is cut. */
  searchMax?: number;
  /** Shortest search the API takes. Shorter text in the address is dropped. */
  searchMin?: number;
  /** Longest text for a filter, by filter id. Others use `MAX_FILTER_LENGTH`. */
  filterMax?: Readonly<Record<string, number>>;
}

const MANAGED = ["search", "sort", "direction", "page", "pageSize"] as const;

function normalise(spec: FilterSpec): Readonly<Record<string, FilterRule>> {
  return Array.isArray(spec)
    ? Object.fromEntries((spec as readonly string[]).map((id) => [id, null]))
    : (spec as Readonly<Record<string, FilterRule>>);
}

function positive(value: string | null, fallback: number, max?: number) {
  const parsed = Number(value);
  const whole = value !== null && Number.isInteger(parsed) && parsed > 0;
  return whole && (max === undefined || parsed <= max) ? parsed : fallback;
}

/** The search of an address, as long as the API takes it, or none. */
function searchOf(url: URLSearchParams, min: number, max: number): string {
  const search = (url.get("search") ?? "").slice(0, max);
  return search.trim().length < min ? "" : search;
}

/**
 * What the address bar says. A hand-edited value that means nothing is
 * dropped or replaced by the default, so a bad link never breaks the page. A
 * filter that takes any text reads "true" as a switch that is on.
 */
export function queryFromUrl(
  url: URLSearchParams,
  spec: FilterSpec,
  {
    pageSize = DEFAULT_QUERY.pageSize,
    searchMax = MAX_SEARCH_LENGTH,
    searchMin = 0,
    filterMax = {},
  }: UrlQueryOptions = {},
): TableQuery {
  const filters: TableFilters = {};
  for (const [id, allowed] of Object.entries(normalise(spec))) {
    const value = url.get(id);
    if (!value) continue;
    const text = value.slice(0, filterMax[id] ?? MAX_FILTER_LENGTH);
    if (allowed === "date") {
      if (isDay(value)) filters[id] = value;
    } else if (allowed === null) {
      filters[id] = value === "true" ? true : text;
    } else if (allowed instanceof RegExp) {
      if (allowed.test(text)) filters[id] = text;
    } else if (allowed.includes(value)) filters[id] = value;
  }
  const sort = url.get("sort");
  return {
    // The API refuses a page over this.
    page: positive(url.get("page"), 1, MAX_PAGE),
    pageSize: positive(url.get("pageSize"), pageSize, MAX_PAGE_SIZE),
    search: searchOf(url, searchMin, searchMax),
    sort: sort
      ? {
          columnId: sort,
          direction: url.get("direction") === "desc" ? "desc" : "asc",
        }
      : null,
    filters,
  };
}

/**
 * The query written into an address, over the address it came from: a
 * parameter this list does not manage, such as `?tab=`, is left alone.
 */
export function urlFromQuery(
  previous: URLSearchParams,
  query: TableQuery,
  spec: FilterSpec,
  { pageSize = DEFAULT_QUERY.pageSize }: UrlQueryOptions = {},
): URLSearchParams {
  const url = new URLSearchParams(previous);
  for (const key of [...MANAGED, ...Object.keys(normalise(spec))]) {
    url.delete(key);
  }
  if (query.search) url.set("search", query.search);
  for (const id of Object.keys(normalise(spec))) {
    const value = query.filters[id];
    if (value === true) url.set(id, "true");
    else if (typeof value === "string" && value !== "") url.set(id, value);
  }
  if (query.sort) {
    url.set("sort", query.sort.columnId);
    url.set("direction", query.sort.direction);
  }
  if (query.page > 1) url.set("page", String(query.page));
  if (query.pageSize !== pageSize) url.set("pageSize", String(query.pageSize));
  return url;
}

/**
 * A list's search, filters, sort, page and page size, kept in the address
 * bar. A link opens a filtered list, and a reload brings the same view back.
 * Pass the same `spec` every render (a constant): it decides which filters
 * the address may carry.
 */
export function useUrlQuery(
  spec: FilterSpec,
  options: UrlQueryOptions = {},
): [TableQuery, (query: TableQuery) => void] {
  const [url, setUrl] = useSearchParams();
  const { pageSize, searchMax, searchMin, filterMax } = options;
  const query = useMemo(
    () =>
      queryFromUrl(url, spec, {
        ...(pageSize ? { pageSize } : {}),
        ...(searchMax ? { searchMax } : {}),
        ...(searchMin ? { searchMin } : {}),
        ...(filterMax ? { filterMax } : {}),
      }),
    [url, spec, pageSize, searchMax, searchMin, filterMax],
  );
  const setQuery = useCallback(
    (next: TableQuery) => {
      setUrl((previous) => urlFromQuery(previous, next, spec, { pageSize }), {
        replace: true,
      });
    },
    [setUrl, spec, pageSize],
  );
  URL_IDS.set(setQuery, new Set(Object.keys(normalise(spec))));
  return [query, setQuery];
}

/**
 * The query as the API takes it: page, search, sort and the filters that are
 * text. `unsorted` is the order to ask for while the viewer has chosen none,
 * such as the late ones first.
 */
export function apiParams(
  query: TableQuery,
  sortable: readonly string[],
  unsorted?: TableSort,
): Record<string, string | number> {
  const params: Record<string, string | number> = {
    page: query.page,
    pageSize: query.pageSize,
  };
  if (query.search) params.search = query.search;
  for (const [id, value] of Object.entries(query.filters)) {
    if (typeof value === "string") params[id] = value;
  }
  const chosen =
    query.sort && sortable.includes(query.sort.columnId) ? query.sort : null;
  const sort = chosen ?? unsorted;
  if (sort) {
    params.sort = sort.columnId;
    params.direction = sort.direction;
  }
  return params;
}

type FetchPage<Row> = (
  page: number,
) => Promise<{ data: readonly Row[]; meta: { total: number } }>;

/** One page of a list as it streams: its rows, and how many there are in all. */
export interface RowPage<Row> {
  rows: readonly Row[];
  total: number;
}

/**
 * Every row of a list, one page at a time, as each arrives. A print streams
 * these, so a list of many thousands is never held whole.
 */
export async function* rowPages<Row>(
  fetchPage: FetchPage<Row>,
): AsyncGenerator<RowPage<Row>> {
  let seen = 0;
  for (let page = 1; ; page++) {
    const { data, meta } = await fetchPage(page);
    seen += data.length;
    if (data.length > 0) yield { rows: data, total: meta.total };
    if (data.length === 0 || seen >= meta.total) return;
  }
}

/** Every row of a list, a page at a time, for an export. `tell` hears how many are in. */
export async function allPages<Row>(
  fetchPage: FetchPage<Row>,
  tell?: (done: number, total: number) => void,
): Promise<Row[]> {
  const rows: Row[] = [];
  for await (const page of rowPages(fetchPage)) {
    rows.push(...page.rows);
    // The list can grow while it is read.
    tell?.(rows.length, Math.max(page.total, rows.length));
  }
  return rows;
}
