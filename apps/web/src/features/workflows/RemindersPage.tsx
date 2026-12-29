import type { OrderSource, WorkflowReminder } from "@orderpilot/shared";
import { BellRing } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  DemoBadge,
  EmptyState,
  PageHeader,
  RecordLink,
  StatusBadge,
} from "@/components/common";
import {
  useWorkflowsInboxReminders,
  useWorkflowsMyReminders,
} from "@/lib/api/generated/endpoints/workflows/workflows";
import { KEEP_FRESH } from "@/lib/useListCount";
import { useOrderLinks } from "@/features/directions/screens/home/homeLinks";
import { formatDate } from "./format";
import { InboxSection } from "./InboxSection";
import { MockBadges } from "./MockBadges";
import { RemindersForYou } from "./RemindersForYou";
import { RolePicker } from "./RolePicker";
import { SprLine } from "./SprLine";
import { useInboxRole, type InboxChoice } from "./useInboxRole";
import { WorkflowNav } from "./WorkflowNav";

const TONES = {
  scheduled: "neutral",
  sent: "info",
  escalated: "danger",
} as const;

const LINK =
  "inline-flex items-center font-mono text-primary underline-offset-4 hover:underline pointer-coarse:min-h-11";

/** A reminder opens the record it is about, such as its SPR, and else its order's page, as Home does. */
function targetOf(
  reminder: WorkflowReminder,
  orderPage: (orderNo: string) => string,
): { to: string; label: string } {
  return reminder.ref
    ? {
        to: `/workflows/sprs/${reminder.ref.recordNo}`,
        label: reminder.ref.recordNo,
      }
    : { to: orderPage(reminder.orderNo), label: reminder.orderNo };
}

/** One reminder in one compact row: what it is about, its dates, and its stage. */
function ReminderRow({ reminder }: { reminder: WorkflowReminder }) {
  const { t } = useTranslation(["workflows", "common"]);
  const links = useOrderLinks();
  const target = targetOf(reminder, links.order);
  return (
    <li className="flex flex-col gap-1 py-s2 sm:flex-row sm:items-center sm:gap-s3">
      <div className="min-w-0 flex-1 space-y-1">
        <p className="font-medium">{reminder.message}</p>
        {/* Its own line, so every row reads the same: the task, what it buys, then its dates. */}
        {reminder.spr ? (
          <p className="flex dx-measure flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
            <SprLine spr={reminder.spr} />
          </p>
        ) : null}
        <p className="flex dx-measure flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
          {/* A due task says so in its message; the other kinds name themselves. */}
          {reminder.kind === "TASK_DUE" ? null : (
            <span>{t(`reminders.kinds.${reminder.kind}`)}</span>
          )}
          <RecordLink to={target.to} className={LINK}>
            {target.label}
          </RecordLink>
          <span>
            {t("reminders.dueOn", { date: formatDate(reminder.dueAt) })}
          </span>
          <span>
            {t("reminders.remindOn", { date: formatDate(reminder.remindAt) })}
          </span>
          {reminder.escalatesAt ? (
            <span>
              {t("reminders.escalatesOn", {
                date: formatDate(reminder.escalatesAt),
              })}
            </span>
          ) : null}
          {reminder.escalatedTo ? (
            <span>
              {t("reminders.escalatedTo", {
                role: t(`roles.${reminder.escalatedTo}`, { ns: "common" }),
              })}
            </span>
          ) : null}
        </p>
      </div>
      <span className="shrink-0">
        <StatusBadge tone={TONES[reminder.stage]}>
          {t(`reminders.stages.${reminder.stage}`)}
        </StatusBadge>
      </span>
    </li>
  );
}

/** The most reminders one list of the page draws. A longer one says so under its last row. */
const SHOWN = 100;

/** The reminders of one source, for the person's own role or the one they opened. */
function useRemindersOf(
  { role, other }: Pick<InboxChoice, "role" | "other">,
  source: OrderSource,
  enabled: boolean,
) {
  const params = { source, pageSize: SHOWN };
  const mine = useWorkflowsMyReminders(params, {
    query: { ...KEEP_FRESH, enabled: enabled && !other && role !== undefined },
  });
  const theirs = useWorkflowsInboxReminders(role ?? "SUPPORT", params, {
    query: { ...KEEP_FRESH, enabled: enabled && other },
  });
  return other ? theirs : mine;
}

/**
 * Reminders for a role: what is due, who has been told, and where it goes
 * next. Those of stored orders come first and are the page's number, which is
 * the number on the bell; the samples' stand apart below. What has already
 * gone out to the person repeats much of the role's list, so it folds away
 * below it; a role with no list of its own sees it open.
 */
export default function RemindersPage() {
  const { t } = useTranslation(["workflows", "common"]);
  const inbox = useInboxRole();
  const { role, mayPick, setRole } = inbox;
  const stored = useRemindersOf(inbox, "stored", true);
  const sampleCount = stored.data?.meta.samples ?? 0;
  const samples = useRemindersOf(inbox, "sample", sampleCount > 0);
  const hasList = role !== undefined;
  const row = (reminder: WorkflowReminder) => (
    <ReminderRow reminder={reminder} />
  );

  return (
    <div className="dx-sheet-wide dx-page">
      <PageHeader
        title={t("reminders.heading")}
        description={t("reminders.description")}
        waiting={stored.isLoading ? "samples" : undefined}
        meta={
          <MockBadges
            mock={stored.isLoading ? false : stored.data?.meta.mock}
          />
        }
        {...(stored.data
          ? { total: stored.data.meta.total, samples: sampleCount }
          : {})}
      />
      <WorkflowNav />
      {hasList ? null : <RemindersForYou />}
      {mayPick ? (
        <RolePicker value={role ?? "SUPPORT"} onChange={setRole} />
      ) : null}
      <InboxSection
        title={
          role
            ? t("reminders.forRole", {
                role: t(`roles.${role}`, { ns: "common" }),
              })
            : t("reminders.heading")
        }
        query={stored}
        row={row}
        empty={
          <EmptyState
            icon={BellRing}
            title={t("reminders.emptyTitle")}
            description={t("reminders.emptyDescription")}
          />
        }
      />
      {sampleCount > 0 ? (
        <InboxSection
          title={t("samples.title")}
          description={t("samples.reminders")}
          actions={<DemoBadge kind="mock" />}
          query={samples}
          row={row}
          empty={null}
        />
      ) : null}
      {hasList ? <RemindersForYou folded /> : null}
    </div>
  );
}
