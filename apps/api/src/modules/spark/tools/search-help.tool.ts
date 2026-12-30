import {
  isHelpForRole,
  sparkPlaceNeeds,
  type Role,
  type SparkPlace,
} from "@orderpilot/shared";
import { z } from "zod";
import type { AiToolPermissionAsker } from "../../ai/ai-tool-permission.asker.js";
import {
  defineReadOnlyTool,
  type ToolContext,
} from "../../ai/domain/read-only-tool.js";
import type { SparkRun } from "../spark-run.js";
import {
  findHelp,
  helpResultOf,
  type HelpFound,
} from "./spark-help-results.js";

export const SEARCH_HELP = "search_help";

const inputSchema = z.object({
  question: z
    .string()
    .trim()
    .min(1)
    .max(300)
    .describe(
      "What the person wants to do or to know, in a few plain English words, such as: upload a purchase order.",
    ),
});

/** The guide itself, for a question that no page of it answers. */
const THE_GUIDE: SparkPlace = { place: "settings", section: "help" };

/**
 * Looks a question up in the help guide (ADR 0127). The guide is part of this
 * repository and not a table, so the tool reads nobody's data. The page that
 * answers brings the place where it is done as a button, for a role whose job
 * it is; the person presses it (ADR 0108).
 */
export function searchHelpTool(
  permissions: Pick<AiToolPermissionAsker, "ask">,
  run: SparkRun,
) {
  return defineReadOnlyTool({
    name: SEARCH_HELP,
    description:
      "Searches OrderPilot's help guide: short pages that say how to do one thing in the app, step by step, whose job it is, where something is, what a word means, and what the app cannot do. It returns the pages that fit, the best one first. When covered is false, no page answers the question and those returned only come close. It also puts a button to the right place under your answer.",
    permission: "spark.use",
    inputSchema,
    async execute({ question }, context) {
      const found = findHelp(question);
      run.addSources(
        found.topics.map(({ id, title }) => ({
          kind: "help",
          id,
          label: title,
        })),
      );
      const place = placeOf(found, context.actor.role);
      if (place !== null && (await mayOpen(permissions, place, context))) {
        run.addPlace(place);
      }
      return helpResultOf(found, context.actor.role);
    },
  });
}

/** Where the page that answers is done, or null when there is no button for this role. */
function placeOf(
  { covered, topics }: HelpFound,
  role: Role,
): SparkPlace | null {
  const best = topics.at(0);
  if (!covered || best === undefined) return THE_GUIDE;
  if (best.page === null || !isHelpForRole(best, role)) return null;
  return best.section === undefined
    ? { place: best.page }
    : { place: best.page, section: best.section };
}

/**
 * The guide names roles by the permissions OrderPilot sets up, and a System
 * admin may have changed those. A "no" is not audited: nobody asked for it.
 */
async function mayOpen(
  permissions: Pick<AiToolPermissionAsker, "ask">,
  place: SparkPlace,
  { actor, traceId }: ToolContext,
): Promise<boolean> {
  for (const permission of sparkPlaceNeeds(place)) {
    const decision = await permissions.ask({
      actor,
      permission,
      toolName: SEARCH_HELP,
      traceId,
    });
    if (!decision.allowed) return false;
  }
  return true;
}
