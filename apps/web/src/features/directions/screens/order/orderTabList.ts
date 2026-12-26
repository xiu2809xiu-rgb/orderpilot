import type { Session } from "@orderpilot/shared";
import { hasPermission } from "@/stores/session";

const TABS = [
  "lines",
  "documents",
  "checks",
  "messages",
  "activity",
  "versions",
] as const;
export type Tab = (typeof TABS)[number];

/** Messages only for a role that may read them; the server refuses the rest. */
export function tabsFor(session: Session | null): readonly Tab[] {
  return hasPermission(session, "drafts.read")
    ? TABS
    : TABS.filter((tab) => tab !== "messages");
}

/** An unknown tab in the address, or one this person lacks, is not a tab. */
export function isTab(
  tabs: readonly Tab[],
  value: string | null,
): value is Tab {
  return tabs.some((tab) => tab === value);
}
