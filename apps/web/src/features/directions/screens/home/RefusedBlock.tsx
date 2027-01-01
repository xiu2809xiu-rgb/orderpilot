import { ArrowRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { RelativeTime } from "@/components/common/RelativeTime";
import { Button } from "@/components/ui/button";
import { BlockPart } from "./BlockPart";
import { LeadBones, LineBones } from "./HomeBones";
import { HomeLead } from "./HomeLead";
import { HomeLine } from "./HomeLine";
import { BLOCK_ROWS, type useBlockQueries } from "./useBlockQueries";

const ALL = "/audit?refusals=1";

type Refusal = NonNullable<
  ReturnType<typeof useBlockQueries>["refused"]["data"]
>["data"][number];

/**
 * The latest actions the system refused, newest first: the list of a role that
 * reads the audit trail without managing settings, and the one a role that
 * manages settings and reads the audit trail has below its rules. Each says
 * who was refused what, and opens the event in the audit trail, where its hash
 * chain and changes are.
 */
export function RefusedBlock({
  query,
  lead,
}: {
  query: ReturnType<typeof useBlockQueries>["refused"];
  lead: boolean;
}) {
  const { t } = useTranslation("directions-home");
  const { t: tHome } = useTranslation("home");
  const events = query.data?.data ?? [];
  const eventHref = (event: Refusal) => `/audit?event=${event.id}`;
  const first = (event: Refusal) => (
    <HomeLead
      sentence={event.summary}
      facts={<RelativeTime value={event.occurredAt} />}
      action={
        <Button asChild size="lg" className="w-full sm:w-auto">
          <Link
            to={eventHref(event)}
            aria-label={t("block.actionOn", {
              action: tHome("refused.open"),
              record: event.summary,
            })}
          >
            {tHome("refused.open")}
            <ArrowRight aria-hidden="true" />
          </Link>
        </Button>
      }
    />
  );
  return (
    <BlockPart
      title={tHome("refused.title")}
      query={query}
      items={events}
      lead={lead ? first : undefined}
      line={(event) => (
        <HomeLine
          key={event.id}
          to={eventHref(event)}
          title={event.summary}
          when={<RelativeTime value={event.occurredAt} />}
        />
      )}
      waiting={
        lead ? (
          <>
            <LeadBones long />
            <LineBones rows={BLOCK_ROWS - 1} className="mt-4" more />
          </>
        ) : (
          <LineBones rows={BLOCK_ROWS} more />
        )
      }
      empty={{
        title: tHome("refused.emptyTitle"),
        description: tHome("refused.emptyDescription"),
      }}
      viewAll={{ to: ALL, total: query.data?.meta.total ?? 0 }}
    />
  );
}
