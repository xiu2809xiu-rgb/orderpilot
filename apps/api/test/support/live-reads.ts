import { AsyncLocalStorage, AsyncResource } from "node:async_hooks";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { LIVE_LIST_NAMES, type LiveList } from "@orderpilot/shared";
import type { NextFunction, Request, Response } from "express";
import pg from "pg";
import type { TableName } from "../../src/database/prisma.service.js";
import { LISTS_OF_TABLE, isTableName } from "../../src/live/live-tables.js";

// Every HTTP test is a test of LISTS_OF_TABLE too (ADR 0111). The harness
// notes which tables each live route reads, from the SQL itself, and fails the
// file when a route reads one that is not named for its list: a change to that
// table would leave the open pages with old figures.

const BASE = "/api/v1/";

/** The guards of every request read these, and the names of people come from the first. */
const READ_BY_EVERY_ROUTE: ReadonlySet<TableName> = new Set([
  "User",
  "RefreshToken",
  "RolePermission",
]);

/**
 * Read together with a table that is named, and of no interest without a
 * change to that one. An order shows whether its document is confirmed, and
 * that is on the document's own row.
 */
const COMES_WITH_ANOTHER: Partial<Record<LiveList, readonly TableName[]>> = {
  orders: [
    "DocumentPage",
    "DocumentExtraction",
    "DocumentClassification",
    "DocumentField",
  ],
};

export function liveListOf(route: string): LiveList | undefined {
  return LIVE_LIST_NAMES.find(
    (list) => route === `${BASE}${list}` || route.startsWith(`${BASE}${list}/`),
  );
}

/** The tables this route reads that LISTS_OF_TABLE does not name for its list. */
export function unnamedTables(
  route: string,
  tables: Iterable<string>,
): TableName[] {
  const list = liveListOf(route);
  if (list === undefined) return [];
  return [...tables]
    .filter(isTableName)
    .filter(
      (table) =>
        !LISTS_OF_TABLE[table].includes(list) &&
        !READ_BY_EVERY_ROUTE.has(table) &&
        !(COMES_WITH_ANOTHER[list] ?? []).includes(table),
    )
    .sort();
}

const tablesOfRequest = new AsyncLocalStorage<Set<string>>();
let watching = false;

/** Notes the tables of every query, for the request it was made for. Once for the test process. */
function watchQueries(): void {
  if (watching) return;
  watching = true;
  const client = pg.Client.prototype as unknown as {
    query: (...args: unknown[]) => unknown;
  };
  const query = client.query;
  client.query = function (...args) {
    const tables = tablesOfRequest.getStore();
    if (tables !== undefined) {
      for (const match of sqlOf(args[0]).matchAll(
        /(?:FROM|JOIN)\s+(?:"public"\.)?"(\w+)"/g,
      )) {
        if (match[1] !== undefined) tables.add(match[1]);
      }
    }
    return query.apply(this, args);
  };
  // A query that waited for a free connection runs where another request let
  // one go. Bound, it still counts for the request that asked.
  const pool = pg.Pool.prototype as unknown as {
    connect: (callback?: (...args: unknown[]) => void) => unknown;
  };
  const connect = pool.connect;
  pool.connect = function (callback) {
    return callback === undefined
      ? connect.call(this)
      : connect.call(this, AsyncResource.bind(callback));
  };
}

function sqlOf(query: unknown): string {
  if (typeof query === "string") return query;
  if (typeof query === "object" && query !== null && "text" in query) {
    return typeof query.text === "string" ? query.text : "";
  }
  return "";
}

export interface LiveReads {
  /** What each live route has read so far, by its pattern. */
  readonly byRoute: ReadonlyMap<string, ReadonlySet<string>>;
  /** Throws, with what to do, when a route read a table that is not named for its list. */
  check(): void;
}

/** Install it before anything else, so every request runs inside it. */
export function watchLiveReads(app: NestExpressApplication): LiveReads {
  watchQueries();
  const byRoute = new Map<string, Set<string>>();
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "GET") {
      next();
      return;
    }
    const tables = new Set<string>();
    res.once("close", () => {
      const path = (req.route as { path?: unknown } | undefined)?.path;
      // A refusal reads less, or something else: only an answer shows data.
      if (typeof path !== "string" || res.statusCode >= 300) return;
      const route = `${req.baseUrl}${path}`;
      const known = byRoute.get(route) ?? new Set<string>();
      for (const table of tables) known.add(table);
      byRoute.set(route, known);
    });
    tablesOfRequest.run(tables, next);
  });
  return {
    byRoute,
    check: () => {
      const gaps = [...byRoute].flatMap(([route, tables]) =>
        unnamedTables(route, tables).map(
          (table) => `GET ${route} reads ${table}`,
        ),
      );
      if (gaps.length === 0) return;
      throw new Error(
        [
          "An open page would not hear of a change to a table it shows:",
          ...gaps,
          "Name the list for that table in apps/api/src/live/live-tables.ts (ADR 0111).",
        ].join("\n"),
      );
    },
  };
}
