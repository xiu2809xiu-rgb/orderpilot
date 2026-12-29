import type { HelpTopicId } from "@orderpilot/shared";
import type { HelpWalk } from "../help-walker.js";
import { ADMIN_WALKS } from "./admin.js";
import { AROUND_WALKS } from "./around.js";
import { DOCUMENT_WALKS } from "./documents.js";
import { LOOKUP_WALKS } from "./lookup.js";
import { ORDER_WALKS } from "./orders.js";
import { TASK_WALKS } from "./tasks.js";

/**
 * How each page of the help guide is followed in the app. The type asks for
 * every page, so a new one does not compile until somebody has walked it.
 */
export const HELP_WALKS: Readonly<Record<HelpTopicId, HelpWalk>> = {
  ...DOCUMENT_WALKS,
  ...ORDER_WALKS,
  ...TASK_WALKS,
  ...LOOKUP_WALKS,
  ...AROUND_WALKS,
  ...ADMIN_WALKS,
};
