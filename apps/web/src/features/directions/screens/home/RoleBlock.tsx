import type { HomeBlock } from "./homeAccess";
import { OverdueBlock } from "./OverdueBlock";
import { RefusedBlock } from "./RefusedBlock";
import { RulesBlock } from "./RulesBlock";
import type { useBlockQueries } from "./useBlockQueries";

/**
 * A role's own list: the one of a role with no inbox in the place of the
 * timeline, or the one a role with an inbox or with rules gets added below.
 * With `lead` its first entry is the large thing of the page.
 */
export function RoleBlock({
  block,
  queries,
  lead,
}: {
  block: Exclude<HomeBlock, "tasks">;
  queries: ReturnType<typeof useBlockQueries>;
  lead: boolean;
}) {
  if (block === "overdue") {
    return <OverdueBlock query={queries.overdue} lead={lead} />;
  }
  if (block === "refused") {
    return <RefusedBlock query={queries.refused} lead={lead} />;
  }
  return <RulesBlock query={queries.rules} />;
}
