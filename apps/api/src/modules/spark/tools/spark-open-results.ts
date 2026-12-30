import {
  isSparkPage,
  type SparkOrderTab,
  type SparkPageName,
  type SparkPlace,
  type SparkSettingsSection,
} from "@orderpilot/shared";
import { z } from "zod";

// What offer_to_open hands the model: that the place is offered under the answer,
// with a label of our own, or why it is not. A label is built from our words and
// the record the server read, never from the model's.

export const OPEN_REFUSALS = [
  "no_access",
  "not_found",
  "needs_id",
  "too_many",
  "not_offered",
] as const;
export type OpenRefusal = (typeof OPEN_REFUSALS)[number];

export const openResultSchema = z.union([
  z.object({
    offered: z.literal(true),
    label: z.string(),
    note: z.string(),
  }),
  z.object({
    offered: z.literal(false),
    reason: z.enum(OPEN_REFUSALS),
    message: z.string(),
  }),
]);
export type OpenResult = z.infer<typeof openResultSchema>;

export const OPENED_NOTHING =
  "It is offered under the answer. Nothing was opened.";

export const OPEN_REFUSAL_MESSAGES: Readonly<Record<OpenRefusal, string>> = {
  no_access: "The person's role may not open that, so no button was added.",
  not_found:
    "There is nothing to open with that number or id, so no button was added.",
  needs_id:
    "Say which record: its number, or for an upload its id from find_documents. No button was added.",
  too_many:
    "The answer already holds three buttons, so this one was not added.",
  not_offered:
    "That upload does not count as synthetic demo data, so no button was added. The person's role is not the reason.",
};

/** The pages by the names the menu gives them. */
const PAGE_WORDS: Readonly<Record<SparkPageName, string>> = {
  home: "Home",
  tasks: "My tasks",
  orders: "Orders",
  upload: "Upload",
  documents: "Documents",
  exceptions: "Exceptions",
  customers: "Customers",
  vendors: "Vendors",
  items: "Items",
  measures: "KPIs",
  users: "Users",
  roles: "Roles",
  audit: "Audit log",
  monitoring: "Monitoring",
  connectors: "Connectors",
  settings: "Settings",
};

/** The sections of Settings by the names its own menu gives them. */
const SECTION_WORDS: Readonly<Record<SparkSettingsSection, string>> = {
  account: "Account",
  privacy: "Privacy",
  appearance: "Appearance",
  ai: "AI assistant",
  shortcuts: "Keyboard shortcuts",
  help: "Help and words",
  health: "System health",
  pictures: "Profile pictures",
};

const TAB_WORDS: Readonly<Record<SparkOrderTab, string>> = {
  lines: "Lines",
  documents: "Documents",
  checks: "Checks",
  messages: "Messages",
  activity: "Activity",
  versions: "Versions",
};

export function labelOf(place: SparkPlace): string {
  const name = place.place;
  if (place.section !== undefined) {
    return `${SECTION_WORDS[place.section]} in Settings`;
  }
  if (isSparkPage(name)) return `the ${PAGE_WORDS[name]} page`;
  if (name === "document") {
    const at = place.page === undefined ? "" : `, page ${String(place.page)}`;
    return `your upload ${place.name ?? ""}${at}`;
  }
  const tab = place.tab === undefined ? "" : `, ${TAB_WORDS[place.tab]} tab`;
  return `${name} ${place.id ?? ""}${tab}`;
}

export const offeredOpen = (place: SparkPlace): OpenResult => ({
  offered: true,
  label: labelOf(place),
  note: OPENED_NOTHING,
});

export const refusedOpen = (reason: OpenRefusal): OpenResult => ({
  offered: false,
  reason,
  message: OPEN_REFUSAL_MESSAGES[reason],
});
