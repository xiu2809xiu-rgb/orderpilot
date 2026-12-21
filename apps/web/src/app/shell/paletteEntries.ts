import type { Session } from "@orderpilot/shared";
import type { TFunction } from "i18next";
import {
  CircleHelp,
  Settings,
  Sparkles,
  Upload,
  type LucideIcon,
} from "lucide-react";
import { actionsFor, type AppAction } from "@/lib/actions";
import type { RecordTab } from "@/stores/recordTabs";
import { matchesQuery } from "./paletteMatch";
import { panelMenu } from "./panelMenu";
import { UPLOAD_PATH } from "./demoParts";

/** A page or an action: one line with an icon, and what happens on Enter. */
export interface PlainEntry {
  id: string;
  label: string;
  icon: LucideIcon;
  keywords: readonly string[];
  /** A page opens this address. */
  to?: string;
  /** An action runs. */
  action?: AppAction;
}

/** The theme and sign-out sit at the end: they are the ones nobody searches for. */
const LAST = ["theme.light", "theme.dark", "session.signOut"];

/** The id of the entry that opens the Spark panel. */
export const SPARK_ENTRY_ID = "spark.open";

/**
 * The demo tool of the top bar, with the label it uses. It is not a place of
 * the menu, so it never joins "Go to": that list is the menu and nothing else
 * (ADR 0036, and the end-to-end test of every role's menu). It gets a group of
 * its own. A real deployment does not have it.
 */
export interface DemoPlaces {
  upload: boolean;
}

/** The places of the side panel, in its order, then Settings and Help and words. */
export function pageEntries(
  session: Session | null,
  t: TFunction,
): PlainEntry[] {
  const pages = panelMenu(session)
    .flatMap((group) => group.rows)
    .map(({ entry }): PlainEntry => ({
      id: entry.id,
      label: t(entry.label),
      icon: entry.icon,
      keywords: [],
      to: entry.to,
    }));
  return [
    ...pages,
    {
      id: "settings",
      label: t("nav.settings"),
      icon: Settings,
      keywords: [],
      to: "/settings",
    },
    {
      id: "help",
      label: t("settings:nav.sections.help"),
      icon: CircleHelp,
      keywords: [],
      to: "/settings?section=help",
    },
  ];
}

/** What a demo session adds to the palette, under its own heading. */
export function demoEntries(t: TFunction, demo: DemoPlaces): PlainEntry[] {
  return demo.upload
    ? [
        {
          id: "upload",
          label: t("shell.upload"),
          icon: Upload,
          keywords: ["document", "purchase order", "read"],
          to: UPLOAD_PATH,
        },
      ]
    : [];
}

/**
 * Spark, for whoever holds `spark.use` in any deployment, so under a heading
 * of its own and not under Demo. It is not a place of the menu either.
 */
export function sparkEntries(
  t: TFunction,
  available: boolean,
  openSpark: () => void,
): PlainEntry[] {
  return available
    ? [
        {
          id: SPARK_ENTRY_ID,
          label: t("shell.spark"),
          icon: Sparkles,
          keywords: ["ask", "stock", "orders"],
          action: {
            id: SPARK_ENTRY_ID,
            label: "shell.spark",
            icon: Sparkles,
            run: openSpark,
          },
        },
      ]
    : [];
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * What the role may do. An action that only bears the name of a page is left
 * out, so "Customers" is listed once, under Go to.
 */
export function actionEntries(
  session: Session | null,
  t: TFunction,
  pages: readonly PlainEntry[],
): PlainEntry[] {
  const entries = actionsFor(session)
    .map((action): PlainEntry => ({
      id: action.id,
      label: t(action.label, {
        ns: action.namespace ?? "common",
        defaultValue: action.label,
      }),
      icon: action.icon,
      keywords: action.keywords ?? [],
      action,
    }))
    .filter((entry) => !pages.some((page) => same(page.label, entry.label)));
  const rank = (entry: PlainEntry) => LAST.indexOf(entry.id);
  // Array.sort is stable: the others keep the order they were registered in.
  return entries.sort((a, b) => rank(a) - rank(b));
}

/** The entries a typed query leaves. An empty query leaves them all. */
export const matching = (entries: readonly PlainEntry[], query: string) =>
  entries.filter((entry) =>
    matchesQuery(query, [entry.label, ...entry.keywords]),
  );

/** The most recent open records first: the strip appends, so the last is the newest. */
export const recentTabs = (tabs: readonly RecordTab[], limit = 5) =>
  tabs.slice(-limit).reverse();
