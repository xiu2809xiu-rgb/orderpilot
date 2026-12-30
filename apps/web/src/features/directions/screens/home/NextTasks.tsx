import { taskSourceOf, type WorkflowTask } from "@orderpilot/shared";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { useDueWords } from "@/components/parts/useDueWords";
import { HomeLine } from "./HomeLine";
import { sprHref, useOrderLinks } from "./homeLinks";
import { taskSentence } from "./taskSentence";

function NextLine({ task }: { task: WorkflowTask }) {
  const { t } = useTranslation("directions-home");
  const links = useOrderLinks();
  const due = useDueWords(task.dueAt);
  const sentence = taskSentence(t, task);
  const order = task.orderNo;
  // An SPR is read and decided on its own page; any other task is on its order's.
  const to =
    task.kind === "APPROVE_SPR" && task.ref
      ? sprHref(task.ref.recordNo)
      : order
        ? links.order(order)
        : task.ref
          ? sprHref(task.ref.recordNo)
          : undefined;
  const meta = [
    ...(order && !sentence.includes(order) ? [order] : []),
    ...(taskSourceOf(task) === "sample" ? [t("timeline.sample")] : []),
  ];
  return (
    <HomeLine
      to={to}
      title={sentence}
      when={<time dateTime={due.dueAt.toISOString()}>{due.text}</time>}
      meta={meta.join(" · ")}
      taskId={task.id}
      orderNo={order}
    />
  );
}

/** What the whole list holds beyond this page: work, or only samples, and how many of them in all. */
export interface MoreTasks {
  of: "work" | "samples";
  count: number;
}

/**
 * What comes after the task in hand: one short line each, and one link to the
 * whole list when it holds more. The link counts the work, as the menu does;
 * when the page already shows all of that, it says how many samples there are.
 */
export function NextTasks({
  tasks,
  more,
}: {
  tasks: readonly WorkflowTask[];
  more: MoreTasks | null;
}) {
  const { t } = useTranslation("directions-home");
  return (
    <ul className="home-lines">
      {tasks.map((task) => (
        <NextLine key={task.id} task={task} />
      ))}
      {more ? (
        <li className="home-entry home-more">
          <Link to="/workflows" className="home-fact-link">
            {t(more.of === "work" ? "timeline.all" : "timeline.allSamples", {
              count: more.count,
            })}
          </Link>
        </li>
      ) : null}
    </ul>
  );
}
