import { taskSourceOf, type WorkflowTask } from "@orderpilot/shared";
import { Inbox } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { AnimatedList } from "@/components/kit/AnimatedList";
import { EmptyState } from "@/components/parts/EmptyState";
import { HomeSection } from "./HomeSection";
import { HomeQuery } from "./HomeQuery";
import { NeedRow } from "./NeedRow";
import { RowSkeletons } from "./RowSkeletons";
import type { useCompleteTask } from "./useCompleteTask";
import type { useHomeTasks } from "./useHomeTasks";
import type { useNeedFocus } from "./useNeedFocus";

/** Tasks listed in Needs you; the rest are counted and the inbox holds them. */
const SHOWN = 5;

/**
 * The work section of home for a role with an inbox, after the overview: its
 * open tasks, earliest due first (`byDueTime`), so the longest overdue is
 * first, each with its timer and one action. The rows arrive once when the
 * screen is first seen, then stay still: a list someone works in never moves.
 * Past five tasks the rest are counted, with a link to the inbox; five keep
 * the section from filling the page. Samples fill the places the work leaves
 * free, under a heading of their own, and are counted apart from it.
 */
export function NeedsYou({
  home,
  completion,
  focus,
}: {
  home: ReturnType<typeof useHomeTasks>;
  completion: ReturnType<typeof useCompleteTask>;
  focus: ReturnType<typeof useNeedFocus>;
}) {
  const { t } = useTranslation("directions-home");
  const shown = home.tasks.slice(0, SHOWN);
  const work = shown.filter((task) => taskSourceOf(task) === "stored");
  const samples = shown.slice(work.length);
  const more = Math.max(0, home.total - work.length);
  const moreSamples = Math.max(0, home.samples - samples.length);
  // `from` is the place of the first row in `shown`, which the focus follows.
  const rows = (tasks: readonly WorkflowTask[], from: number) => (
    <AnimatedList stagger={0.03} className="-my-3 divide-y divide-border">
      {tasks.map((task, index) => (
        <NeedRow
          key={task.id}
          task={task}
          busy={completion.isBusy(task)}
          onComplete={() => {
            focus.followNext(task, from + index);
            completion.complete(task);
          }}
        />
      ))}
    </AnimatedList>
  );

  return (
    <HomeSection title={t("needs.title")} work className="min-w-0">
      <div ref={focus.listRef}>
        <HomeQuery query={home.list} loading={<RowSkeletons />}>
          {shown.length === 0 ? (
            <EmptyState
              icon={Inbox}
              title={t("needs.empty.title")}
              description={t("needs.empty.description")}
            />
          ) : (
            <>
              {work.length > 0 ? (
                rows(work, 0)
              ) : (
                <p className="fs-14 text-muted-foreground">
                  {t("needs.empty.title")}
                </p>
              )}
              {samples.length > 0 ? (
                <>
                  <h3 className="dx-block-title mt-6 mb-4">
                    {t("needs.samples")}
                  </h3>
                  {rows(samples, work.length)}
                </>
              ) : null}
              {more + moreSamples > 0 ? (
                <p className="fs-14 mt-4 flex flex-wrap items-center justify-between gap-x-4 border-t border-border pt-3 text-muted-foreground">
                  <span className="flex flex-wrap gap-x-4">
                    {more > 0 ? (
                      <span>{t("needs.more", { count: more })}</span>
                    ) : null}
                    {moreSamples > 0 ? (
                      <span>
                        {t("needs.moreSamples", { count: moreSamples })}
                      </span>
                    ) : null}
                  </span>
                  <Link
                    to="/workflows"
                    className="inline-flex items-center font-medium text-ring underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:min-h-11"
                  >
                    {t("needs.viewAll")}
                  </Link>
                </p>
              ) : null}
            </>
          )}
        </HomeQuery>
      </div>
    </HomeSection>
  );
}
