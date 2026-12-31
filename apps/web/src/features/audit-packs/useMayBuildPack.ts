import type { Permission } from "@orderpilot/shared";
import { hasPermission, useSessionStore } from "@/stores/session";

/** A pack shows what all of these open, so the server asks for each of them. */
const NEEDED: readonly Permission[] = [
  "auditPacks.build",
  "orders.read",
  "documents.read",
  "workflows.read",
];

/** Whether the person is offered an audit pack. The server decides again when they ask for one. */
export function useMayBuildPack(): boolean {
  const session = useSessionStore((state) => state.session);
  return NEEDED.every((permission) => hasPermission(session, permission));
}
