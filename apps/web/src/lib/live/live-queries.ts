import {
  API_BASE_PATH,
  LIVE_LIST_NAMES,
  type LiveList,
} from "@orderpilot/shared";
import type { Query } from "@tanstack/react-query";

/**
 * What a page does when something it shows has changed:
 *
 * - `refresh`: the new answer takes the place of the old one, once nobody is in
 *   the middle of something. For lists, and for pages that are only read.
 * - `at once`: the same without that wait. For the counts and marks in the
 *   frame around the page.
 * - `tell`: the page stays as it is and says that it has changed. For a page
 *   where a person decides about what it shows: an answer that arrived unseen
 *   would let them confirm a value they never read, and the version the server
 *   checks would arrive with it, so the server could not refuse.
 */
export type WhenChanged = "refresh" | "at once" | "tell";

/** What a query can say about itself. A generated one says it with its address already. */
// A type and not an interface: the library asks for something with an index signature.
// eslint-disable-next-line @typescript-eslint/consistent-type-definitions
export type LiveMeta = {
  /** The address it reads, under /api/v1, for a query whose key does not start with it. */
  address?: string;
  whenChanged?: WhenChanged;
  /**
   * For a count: the hash of the query with which an open page shows the list
   * that is counted. The count comes with that page (`useCountInStep`).
   */
  broughtBy?: string;
};

declare module "@tanstack/react-query" {
  interface Register {
    queryMeta: LiveMeta;
  }
}

/** The history of a record. Every change writes to it, so it is asked for with any of them. */
const HISTORY = "/operation-log";

/** Addresses below a list that are lists themselves, or only read. Any other one is about a record. */
const ALSO_REFRESHED = [
  "/workflows/tasks",
  "/workflows/inboxes",
  "/workflows/reminders",
  "/master-data",
  "/tracker",
  "/documents/filters",
  HISTORY,
];

/** The files of a record: a list below it that is only read, and that goes on while a new file is being read. */
const FILES_OF_A_RECORD = "/attachments";

/** Lists that are decided on where they stand: a switch or a button in the row itself. */
const DECIDED_IN_THE_LIST = ["/governance/matrix", "/profile-pictures"];

const isUnder = (address: string, root: string) =>
  address === root || address.startsWith(`${root}/`);

/** What a query reads, under /api/v1 and without its filters. Null for one that is not live. */
function addressOf(query: Query): string | null {
  const first = query.queryKey[0];
  const address =
    query.meta?.address ??
    (typeof first === "string" && first.startsWith(`${API_BASE_PATH}/`)
      ? first.slice(API_BASE_PATH.length)
      : null);
  return address?.split("?")[0] ?? null;
}

/** Whether a query shows something of these lists. */
export function isAbout(query: Query, lists: readonly LiveList[]): boolean {
  const address = addressOf(query);
  if (address === null) return false;
  if (isUnder(address, HISTORY)) return lists.length > 0;
  return lists.some((list) => isUnder(address, `/${list}`));
}

/** Whether the live updates bring a query up to date. */
export const isLive = (query: Query): boolean =>
  isAbout(query, LIVE_LIST_NAMES);

/** The hash of the query that a count comes with, while a page shows the list that is counted. */
export const broughtBy = (query: Query): string | undefined =>
  // Not the query's own meta, which holds only what the last of its observers says.
  query.observers.map(({ options }) => options.meta?.broughtBy).find(Boolean);

/** Whether a query asks again by itself at this moment, as a document that is being read does. */
export function asksByItself(query: Query): boolean {
  return query.observers.some(({ options }) => {
    const every = options.refetchInterval;
    return Boolean(typeof every === "function" ? every(query) : every);
  });
}

export function whenChanged(query: Query): WhenChanged {
  if (query.meta?.whenChanged) return query.meta.whenChanged;
  const address = addressOf(query) ?? "";
  if (DECIDED_IN_THE_LIST.includes(address)) return "tell";
  if (
    LIVE_LIST_NAMES.some((list) => address === `/${list}`) ||
    ALSO_REFRESHED.some((root) => isUnder(address, root)) ||
    address.endsWith(FILES_OF_A_RECORD) ||
    // Its page is made to change while somebody looks at it.
    asksByItself(query)
  ) {
    return "refresh";
  }
  return "tell";
}

/** Numbers and times that only the server compares. Alone they are nothing a person can see. */
const NOT_SEEN = new Set([
  "version",
  "documentVersion",
  "fieldVersion",
  "updatedAt",
]);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Whether two answers show a person the same. */
export function looksTheSame(one: unknown, other: unknown): boolean {
  if (Object.is(one, other)) return true;
  if (Array.isArray(one) && Array.isArray(other)) {
    return (
      one.length === other.length &&
      one.every((item, index) => looksTheSame(item, other[index]))
    );
  }
  if (!isRecord(one) || !isRecord(other)) return false;
  const names = new Set([...Object.keys(one), ...Object.keys(other)]);
  return [...names].every(
    (name) => NOT_SEEN.has(name) || looksTheSame(one[name], other[name]),
  );
}
