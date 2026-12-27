import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { cn } from "@/lib/utils";
import { LeadBones, LineBones } from "./HomeBones";
import { HomeLead } from "./HomeLead";
import { HomePart } from "./HomePart";
import { HomeQuery } from "./HomeQuery";

interface BlockPartProps<T> {
  title: string;
  query: {
    isPending: boolean;
    isError: boolean;
    error: unknown;
    refetch: () => unknown;
  };
  items: readonly T[];
  /** The first entry, drawn large. Left out, every entry is a line. */
  lead?: (item: T) => ReactNode;
  /** One entry as a line, with its own key. */
  line: (item: T) => ReactNode;
  empty: { title: string; description: string };
  /** The whole list, when there is more than the rows shown. `samples` says that is all it holds. */
  viewAll?: { to: string; total: number; samples?: boolean };
}

/**
 * A list of Home that is not the timeline: the overdue orders, the refused
 * actions or the business rules. A request that is loading shows the shape of
 * what comes, one that failed shows the trace id and a retry, one the role may
 * not read says so, and one with nothing says what that means.
 */
export function BlockPart<T>({
  title,
  query,
  items,
  lead,
  line,
  empty,
  viewAll,
}: BlockPartProps<T>) {
  const { t } = useTranslation("directions-home");
  const [first] = items;
  const large = lead && first !== undefined ? lead(first) : null;
  const lines = large ? items.slice(1) : items;
  return (
    <HomePart title={title}>
      <HomeQuery
        query={query}
        loading={
          <>
            {lead ? <LeadBones /> : null}
            <LineBones />
          </>
        }
      >
        {items.length === 0 ? (
          lead ? (
            <HomeLead sentence={empty.title} facts={empty.description} />
          ) : (
            <p className="fs-14 text-muted-foreground">{empty.title}</p>
          )
        ) : (
          <>
            {large}
            {lines.length > 0 ? (
              <ul className={cn("home-lines", large && "mt-4")}>
                {lines.map(line)}
              </ul>
            ) : null}
            {viewAll && viewAll.total > items.length ? (
              <p className="home-more">
                <Link to={viewAll.to} className="home-fact-link">
                  {viewAll.samples
                    ? t("block.viewSamples", { count: viewAll.total })
                    : t("block.viewAll", { total: viewAll.total })}
                </Link>
              </p>
            ) : null}
          </>
        )}
      </HomeQuery>
    </HomePart>
  );
}
