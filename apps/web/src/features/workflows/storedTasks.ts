import type { InboxRole, TaskKind } from "@orderpilot/shared";

interface InboxView {
  /** Another role's inbox. Leave it out for the person's own. */
  readonly role?: InboxRole | undefined;
  readonly overdue?: boolean;
  readonly kind?: TaskKind | undefined;
}

/**
 * The API list behind an inbox and its filters, with the samples left out. The
 * menu, a home tile and the page itself all count this one list, so they show
 * one number, and that number is work.
 */
export function storedTasksApi({ role, overdue, kind }: InboxView = {}) {
  const query = new URLSearchParams({
    ...(overdue ? { overdue: "true" } : {}),
    ...(kind ? { kind } : {}),
    source: "stored",
  });
  const inbox = role ? `/workflows/inboxes/${role}/tasks` : "/workflows/tasks";
  return `${inbox}?${query.toString()}`;
}
