import { taskSourceOf, type WorkflowTask } from "@orderpilot/shared";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { useDueWords } from "@/components/parts/useDueWords";
import { HomeLead } from "./HomeLead";
import { SprDetail } from "./SprDetail";
import { TaskAmount } from "./TaskAmount";
import { TaskButton } from "./TaskButton";
import { useOrderLinks } from "./homeLinks";
import { taskSentence } from "./taskSentence";

/** The tasks a person decides with a sum of money in mind. The others leave it to the order's page. */
const ABOUT_MONEY: ReadonlySet<WorkflowTask["kind"]> = new Set([
  "RAISE_SPR",
  "APPROVE_SPR",
  "PLACE_VENDOR_PO",
  "CONFIRM_PAYMENT",
]);

const TONE = {
  late: "font-medium text-destructive",
  soon: "font-medium text-warning",
  later: "",
} as const;

/**
 * The task in hand, large: what to do and for whom, how long it is late or
 * has left, the order, and its one button. Only here is lateness red: the
 * lines under it say it in plain words, so the eye has one place to go.
 */
export function NowTask({
  task,
  busy,
  filled,
  onComplete,
}: {
  task: WorkflowTask;
  busy: boolean;
  filled: boolean;
  onComplete: () => void;
}) {
  const { t } = useTranslation("directions-home");
  const links = useOrderLinks();
  const due = useDueWords(task.dueAt);
  const sentence = taskSentence(t, task);
  const order = task.orderNo;
  const spr = task.kind === "RAISE_SPR" || task.kind === "APPROVE_SPR";
  return (
    <HomeLead
      sentence={sentence}
      facts={
        <>
          <time dateTime={due.dueAt.toISOString()} className={TONE[due.tone]}>
            {due.text}
          </time>
          {order ? (
            <Link to={links.order(order)} className="home-fact-link">
              {/* A sentence that names the order need not be followed by its number again. */}
              {sentence.includes(order) ? t("needs.openOrder") : order}
            </Link>
          ) : null}
          {spr ? (
            <SprDetail task={task} showRef={task.kind === "RAISE_SPR"} />
          ) : null}
          {ABOUT_MONEY.has(task.kind) ? <TaskAmount task={task} /> : null}
          {taskSourceOf(task) === "sample" ? (
            <span>{t("timeline.sample")}</span>
          ) : null}
        </>
      }
      action={
        <TaskButton
          task={task}
          busy={busy}
          filled={filled}
          onComplete={onComplete}
        />
      }
    />
  );
}
