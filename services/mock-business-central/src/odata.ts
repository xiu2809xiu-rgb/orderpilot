import { z } from "zod";
import { badRequest } from "./errors.js";

export type Row = Record<string, unknown> & { id: string };

/** What the server answers a list with when no `$top` is given: API v2.0 pages at 100. */
export const DEFAULT_PAGE_SIZE = 100;
const MAX_FILTER_LENGTH = 1000;
const MAX_CLAUSES = 10;
const MAX_TOP = 20000;

// ---- The query string ----------------------------------------------------------

const countSchema = z
  .string()
  .regex(/^\d{1,9}$/u, "must be a whole number of 0 or more")
  .transform(Number);

const querySchema = z.object({
  $top: countSchema.optional(),
  $skip: countSchema.optional(),
  $filter: z.string().max(MAX_FILTER_LENGTH).optional(),
});

export interface ListQuery {
  top: number | undefined;
  skip: number;
  filter: Filter | null;
}

/** Only `$top`, `$skip` and `$filter` are served: any other `$` option is refused, not ignored. */
export function parseListQuery(params: URLSearchParams): ListQuery {
  const given: Record<string, string> = {};
  for (const [name, value] of params) {
    if (name.startsWith("$") && !(name in querySchema.shape)) {
      throw badRequest(
        `The query option ${name} is not supported by this mock. Use $top, $skip or $filter.`,
      );
    }
    if (name in querySchema.shape) {
      if (name in given) {
        throw badRequest(`The query option ${name} is given twice.`);
      }
      given[name] = value;
    }
  }
  const parsed = querySchema.safeParse(given);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw badRequest(
      `Bad Request - Error in query syntax: ${String(issue?.path[0] ?? "")} ${issue?.message ?? ""}`.trim(),
    );
  }
  const { $top, $skip, $filter } = parsed.data;
  if ($top !== undefined && $top > MAX_TOP) {
    throw badRequest(`$top may not be more than ${String(MAX_TOP)}.`);
  }
  return {
    top: $top,
    skip: $skip ?? 0,
    filter: $filter === undefined ? null : parseFilter($filter),
  };
}

// ---- $filter: eq, and, startswith, written out by hand --------------------------

type Literal = string | number | boolean | null;

export type Clause =
  | { kind: "eq"; field: string; value: Literal }
  | { kind: "startswith"; field: string; value: string };

/** A list of clauses all of which must hold. There is no `or`, no `not` and no function but `startswith`. */
export type Filter = readonly Clause[];

type Token =
  | { t: "name"; v: string }
  | { t: "text"; v: string }
  | { t: "number"; v: number }
  | { t: "open" | "close" | "comma" };

const NAME_START = /[A-Za-z_]/u;
const NAME_PART = /[A-Za-z0-9_.-]/u;
const DIGIT = /[0-9]/u;

function fail(message: string): never {
  throw badRequest(`Bad Request - Error in query syntax: ${message}`);
}

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let at = 0;
  while (at < text.length) {
    const ch = text.charAt(at);
    if (ch === " ") {
      at += 1;
    } else if (ch === "(" || ch === ")" || ch === ",") {
      tokens.push({ t: ch === "(" ? "open" : ch === ")" ? "close" : "comma" });
      at += 1;
    } else if (ch === "'") {
      let value = "";
      at += 1;
      for (;;) {
        if (at >= text.length) fail("a string is not closed.");
        const c = text.charAt(at);
        if (c === "'") {
          if (text.charAt(at + 1) === "'") {
            value += "'";
            at += 2;
            continue;
          }
          at += 1;
          break;
        }
        value += c;
        at += 1;
      }
      tokens.push({ t: "text", v: value });
    } else if (NAME_START.test(ch) || DIGIT.test(ch) || ch === "-") {
      // A name, a number or a bare GUID or date: they all run to the next separator.
      let end = at + 1;
      while (end < text.length && NAME_PART.test(text.charAt(end))) end += 1;
      const word = text.slice(at, end);
      at = end;
      const asNumber = /^-?\d+(\.\d+)?$/u.test(word) ? Number(word) : null;
      tokens.push(
        asNumber === null
          ? { t: "name", v: word }
          : { t: "number", v: asNumber },
      );
    } else {
      fail(`the character ${ch} is not allowed.`);
    }
  }
  return tokens;
}

const WORD_LITERALS: Readonly<Record<string, Literal>> = {
  true: true,
  false: false,
  null: null,
};

class Reader {
  private at = 0;
  constructor(private readonly tokens: readonly Token[]) {}

  done(): boolean {
    return this.at >= this.tokens.length;
  }
  next(): Token {
    const token = this.tokens[this.at];
    if (!token) return fail("the filter ends too soon.");
    this.at += 1;
    return token;
  }
  expect(kind: "open" | "close" | "comma"): void {
    if (this.next().t !== kind) fail("a bracket or a comma is missing.");
  }
  name(): string {
    const token = this.next();
    if (token.t !== "name") return fail("a field name was expected.");
    return token.v;
  }
}

function literalOf(reader: Reader): Literal {
  const token = reader.next();
  if (token.t === "text" || token.t === "number") return token.v;
  if (token.t === "name") {
    // hasOwn, not `in`: `constructor` and `__proto__` are not words of the filter.
    if (Object.hasOwn(WORD_LITERALS, token.v)) {
      return WORD_LITERALS[token.v] ?? null;
    }
    // A GUID or a date written bare, as API v2.0 does for ids and dates.
    if (
      /^[0-9a-fA-F-]{36}$/u.test(token.v) ||
      /^\d{4}-\d{2}-\d{2}$/u.test(token.v)
    ) {
      return token.v;
    }
  }
  return fail("a value was expected: write text in single quotes.");
}

function clauseOf(reader: Reader): Clause {
  const first = reader.name();
  if (first === "startswith") {
    reader.expect("open");
    const field = reader.name();
    reader.expect("comma");
    const value = literalOf(reader);
    reader.expect("close");
    if (typeof value !== "string") fail("startswith needs text.");
    return { kind: "startswith", field, value };
  }
  const operator = reader.name();
  if (operator !== "eq") {
    fail(
      `the operator ${operator} is not supported by this mock. Use eq, and, startswith.`,
    );
  }
  return { kind: "eq", field: first, value: literalOf(reader) };
}

export function parseFilter(text: string): Filter {
  const reader = new Reader(tokenize(text));
  const clauses: Clause[] = [clauseOf(reader)];
  while (!reader.done()) {
    if (reader.name() !== "and") fail("only and joins two conditions.");
    clauses.push(clauseOf(reader));
    if (clauses.length > MAX_CLAUSES) fail("there are too many conditions.");
  }
  return clauses;
}

/** A field the resource does not have is a 400, as in API v2.0, so a typo never reads as "no rows". */
export function checkFields(filter: Filter, known: ReadonlySet<string>): void {
  for (const clause of filter) {
    if (!known.has(clause.field)) {
      throw badRequest(
        `Could not find a property named '${clause.field}' on this resource.`,
      );
    }
  }
}

export function matches(row: Row, filter: Filter): boolean {
  return filter.every((clause) => {
    const value = row[clause.field];
    if (clause.kind === "eq") return value === clause.value;
    return typeof value === "string" && value.startsWith(clause.value);
  });
}

// ---- Paging ---------------------------------------------------------------------

export interface Page {
  rows: Row[];
  /** Set when more rows follow: the `$skip` and `$top` of the next request. */
  next: { skip: number; top: number | undefined } | null;
}

/** A server-driven page of at most `pageSize` rows, inside what `$top` and `$skip` asked for. */
export function pageOf(
  rows: readonly Row[],
  query: ListQuery,
  pageSize: number,
): Page {
  const end = query.top === undefined ? undefined : query.skip + query.top;
  const window = rows.slice(query.skip, end);
  const page = window.slice(0, pageSize);
  if (window.length <= pageSize) return { rows: page, next: null };
  return {
    rows: page,
    next: {
      skip: query.skip + pageSize,
      top: query.top === undefined ? undefined : query.top - pageSize,
    },
  };
}
