import type { HelpTopic, HelpTopicId } from "@orderpilot/shared";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { cn } from "@/lib/utils";
import { helpAddress } from "../settingsAddress";

/** The element that is the link to a page of the guide. A page stands in the list once. */
export const helpLinkId = (topic: HelpTopicId): string => `help-${topic}`;

/** Pages of the guide, each a link with its title. */
export function HelpTopicLinks({
  topics,
  quiet = false,
  beside,
}: {
  topics: readonly HelpTopic[];
  /** For the pages about what another role does. */
  quiet?: boolean;
  /** What stands at the end of a row. */
  beside?: (topic: HelpTopic) => ReactNode;
}) {
  return (
    <ul className="flex flex-col">
      {topics.map((topic) => (
        <li key={topic.id} className="flex min-w-0 items-center gap-3">
          <Link
            id={helpLinkId(topic.id)}
            to={helpAddress(topic.id)}
            className={cn(
              "fs-14 flex min-h-9 min-w-0 flex-1 items-center rounded-sm py-1 transition-colors hover:text-accent-foreground motion-reduce:transition-none pointer-coarse:min-h-11",
              quiet ? "text-muted-foreground" : "font-medium text-foreground",
            )}
          >
            {topic.title}
          </Link>
          {beside?.(topic)}
        </li>
      ))}
    </ul>
  );
}
