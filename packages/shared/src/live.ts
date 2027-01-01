import { z } from "zod";
import type { Permission } from "./permissions.js";

/**
 * Live updates (P-15 step 2, ADR 0111). When something is stored, the server
 * tells every open page which lists changed. It never says which record, who
 * did it or what it holds: a page that shows such a list asks for it again,
 * through the route that checks the role and masks the values.
 *
 * A list is named by its route under /api/v1, so the web finds the requests
 * that read it by their address. The value is the permission a role needs to
 * be told, the same one as its route. Null is for every signed-in person.
 */
export const LIVE_LISTS = {
  orders: "orders.read",
  tracker: "tracker.read",
  workflows: "workflows.read",
  sprs: "spr.read",
  documents: "documents.read",
  exceptions: "exceptions.read",
  drafts: "drafts.read",
  "master-data": "orders.read",
  users: "users.read",
  connectors: "settings.manage",
  "governance/matrix": "roles.read",
  "governance/notices": "approvals.decide",
  "governance/bank-holds": "workflows.read",
  "profile-pictures": null,
  availability: null,
} as const satisfies Readonly<Record<string, Permission | null>>;

export type LiveList = keyof typeof LIVE_LISTS;

export const LIVE_LIST_NAMES = Object.keys(LIVE_LISTS) as readonly LiveList[];

export function isLiveList(name: string): name is LiveList {
  return Object.hasOwn(LIVE_LISTS, name);
}

/** The route of the stream, under /api/v1. It answers `text/event-stream` and stays open. */
export const LIVE_PATH = "/live";

/**
 * One message of the stream. A name the reader does not know is left out and
 * not refused: during a release an open page is older than the server.
 */
export const liveChangeSchema = z.object({
  lists: z
    .array(z.string())
    .transform((names): LiveList[] => names.filter(isLiveList)),
});
export type LiveChange = z.output<typeof liveChangeSchema>;
