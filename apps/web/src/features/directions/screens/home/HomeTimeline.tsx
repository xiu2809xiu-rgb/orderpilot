import { taskSourceOf } from "@orderpilot/shared";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { WordBlock } from "@/components/common/WordBlock";
import { DoneList } from "./DoneList";
import { LeadBones, LineBones, PartBones } from "./HomeBones";
import { HomeLead } from "./HomeLead";
import { HomePart } from "./HomePart";
import { HomeQuery } from "./HomeQuery";
import { NextTasks, type MoreTasks } from "./NextTasks";
import { NowTask } from "./NowTask";
import { useCompleteTask } from "./useCompleteTask";
import { useDoneToday } from "./useDoneToday";
import { useHomeTasks } from "./useHomeTasks";
import { useSettled } from "./useSettled";
import { useTaskFocus } from "./useTaskFocus";

/** Tasks listed after the one in hand. The rest are behind the link to the list. */
const NEXT_SHOWN = 4;

/** What the list holds that the page does not: work first, then samples. */
function moreThan(
  shown: ReturnType<typeof useHomeTasks>["tasks"],
  { total, samples }: { total: number; samples: number },
): MoreTasks | null {
  const work = shown.filter((task) => taskSourceOf(task) === "stored").length;
  if (total > work) return { of: "work", count: total };
  if (samples > shown.length - work) return { of: "samples", count: samples };
  return null;
}

/**
 * The person's day as one timeline: the task in hand, large, with its one
 * button; the few that follow, one short line each; and what is done, small.
 * The order is the one of `useHomeTasks`: the work before the samples, the
 * longest overdue first. Done today is kept in the browser per person, because
 * the tasks API lists only open tasks: a task finished here or on an order's
 * page is noted with its time, and an Undo takes it out again.
 */
export function HomeTimeline({
  enabled,
  filled,
}: {
  /** Whether the session may complete tasks. */
  enabled: boolean;
  /** Whether the task in hand has the page's one filled button. */
  filled: boolean;
}) {
  const { t } = useTranslation("directions-home");
  const id = useId();
  const home = useHomeTasks(enabled);
  const focus = useTaskFocus(home.tasks);
  const { done, record, forget } = useDoneToday();
  const completion = useCompleteTask({
    onDone: record,
    onUndone: (task) => {
      forget(task);
      focus.followBack(task);
    },
  });
  const shown = home.tasks.slice(0, 1 + NEXT_SHOWN);
  const [now, ...next] = shown;
  const settled = useSettled(now?.id);

  return (
    <section ref={focus.boxRef} aria-labelledby={id} className="home-timeline">
      <h2 id={id} className="sr-only">
        {t("timeline.title")}
      </h2>
      <HomePart group title={t("timeline.now")}>
        <div
          className="home-entry home-now"
          // Stopped here and not at the button, because a task's button may be a link.
          onClickCapture={(event) => {
            if (settled()) return;
            event.preventDefault();
            event.stopPropagation();
          }}
        >
          <HomeQuery query={home.list} loading={<LeadBones long linked />}>
            {now ? (
              <NowTask
                key={now.id}
                task={now}
                busy={completion.isBusy(now)}
                filled={filled}
                onComplete={() => {
                  focus.followNext(now);
                  completion.complete(now);
                }}
              />
            ) : (
              <HomeLead
                sentence={t("needs.empty.title")}
                facts={t("needs.empty.description")}
              />
            )}
          </HomeQuery>
        </div>
      </HomePart>
      {home.list.isPending ? (
        <>
          <PartBones name="w-8">
            <LineBones rows={NEXT_SHOWN} entries more />
          </PartBones>
          <PartBones name="w-18">
            <div className="home-entry home-done">
              <WordBlock still className="w-20" />
            </div>
          </PartBones>
        </>
      ) : (
        <>
          {/* When the work cannot be read, what follows it is not known either. */}
          {!home.list.isError && next.length > 0 ? (
            <HomePart group title={t("timeline.next")}>
              <NextTasks tasks={next} more={moreThan(shown, home)} />
            </HomePart>
          ) : null}
          <HomePart group title={t("timeline.done.title")}>
            <DoneList done={done} />
          </HomePart>
        </>
      )}
    </section>
  );
}
