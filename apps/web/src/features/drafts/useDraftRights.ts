import { hasPermission, useSessionStore } from "@/stores/session";

/**
 * Which buttons this person gets. The server decides for itself and refuses
 * the rest: this only keeps a button that would be refused off the screen.
 */
export function useDraftRights() {
  const session = useSessionStore((state) => state.session);
  const edit = hasPermission(session, "drafts.edit");
  return {
    create: edit && hasPermission(session, "orders.read"),
    edit,
    send: edit && hasPermission(session, "drafts.send"),
  };
}
export type DraftRights = ReturnType<typeof useDraftRights>;
