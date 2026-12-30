import type { Session } from "@orderpilot/shared";
import {
  Activity,
  CircleHelp,
  Image as ImageIcon,
  Keyboard,
  Palette,
  Shield,
  SlidersHorizontal,
  Sparkles,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { hasPermission } from "@/stores/session";
import { visibleControlRows } from "./controlRows";

export const SECTION_IDS = [
  "account",
  "privacy",
  "appearance",
  "ai",
  "shortcuts",
  "help",
  "controls",
  "health",
  "pictures",
] as const;
export type SectionId = (typeof SECTION_IDS)[number];

/**
 * The groups of the list, in its order: the person, how the app looks and
 * answers, how to find out what something means, and what only somebody who
 * runs or checks OrderPilot opens.
 */
export const SECTION_GROUPS = ["you", "app", "help", "admin"] as const;
export type SectionGroup = (typeof SECTION_GROUPS)[number];

export interface SectionDef {
  id: SectionId;
  group: SectionGroup;
  icon: LucideIcon;
  visible: (session: Session | null) => boolean;
}

const everyone = (session: Session | null) => session !== null;

export const ACCOUNT_SECTION: SectionDef = {
  id: "account",
  group: "you",
  icon: UserRound,
  visible: everyone,
};

/** The sections, in the order the list shows them. */
export const SECTIONS: readonly SectionDef[] = [
  ACCOUNT_SECTION,
  { id: "privacy", group: "you", icon: Shield, visible: everyone },
  { id: "appearance", group: "app", icon: Palette, visible: everyone },
  { id: "ai", group: "app", icon: Sparkles, visible: everyone },
  { id: "shortcuts", group: "help", icon: Keyboard, visible: everyone },
  { id: "help", group: "help", icon: CircleHelp, visible: everyone },
  {
    id: "controls",
    group: "admin",
    icon: SlidersHorizontal,
    visible: (session) => visibleControlRows(session).length > 0,
  },
  {
    id: "health",
    group: "admin",
    icon: Activity,
    visible: (session) => hasPermission(session, "settings.manage"),
  },
  {
    id: "pictures",
    group: "admin",
    icon: ImageIcon,
    visible: (session) => hasPermission(session, "users.manage"),
  },
];

export function visibleSections(session: Session | null): SectionDef[] {
  return SECTIONS.filter((section) => section.visible(session));
}
