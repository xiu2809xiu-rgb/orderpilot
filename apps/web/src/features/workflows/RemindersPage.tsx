import type { WorkflowReminder } from "@orderpilot/shared";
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
import { RemindersForYou, useSentToMe } from "./RemindersForYou";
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

/** The samples' reminders, of the person's own role or of the one they opened. */
function useSampleReminders({ role, other }: InboxChoice) {
  const params = { source: "sample", pageSize: SHOWN } as const;
  const mine = useWorkflowsMyReminders(params, {
    query: { ...KEEP_FRESH, enabled: !other && role !== undefined },
  });
  const theirs = useWorkflowsInboxReminders(role ?? "SUPPORT", params, {
    query: { ...KEEP_FRESH, enabled: other },
  });
  return other ? theirs : mine;
}

/**
 * What has gone out to this person or their role about stored orders. It comes
 * first and is the page's number, and the bell counts the same list. Below it
 * stand the samples' reminders: what is due, who has been told and where it
 * goes next, of the person's own role or of the one they opened. The API lists
 * no such plan for a stored order yet.
 */
export default function RemindersPage() {
  const { t } = useTranslation(["workflows", "common"]);
  const inbox = useInboxRole();
  const sent = useSentToMe("stored");
  const samples = useSampleReminders(inbox);
  const sampleCount = samples.data?.meta.total ?? 0;
  const waiting = sent.isLoading || samples.isLoading;

  return (
    <div className="dx-sheet-wide dx-page">
      <PageHeader
        title={t("reminders.heading")}
        description={t("reminders.description")}
        waiting={waiting ? "samples" : undefined}
        meta={<MockBadges mock={waiting ? false : sent.data?.meta.mock} />}
        {...(sent.data
          ? { total: sent.data.meta.total, samples: sampleCount }
          : {})}
      />
      <WorkflowNav />
      <RemindersForYou sent={sent} />
      {inbox.mayPick ? (
        <RolePicker value={inbox.role ?? "SUPPORT"} onChange={inbox.setRole} />
      ) : null}
      {inbox.mayPick || sampleCount > 0 || samples.isError ? (
        <InboxSection
          title={t("samples.title")}
          description={t("samples.reminders")}
          actions={<DemoBadge kind="mock" />}
          query={samples}
          row={(reminder) => <ReminderRow reminder={reminder} />}
          empty={
            <EmptyState icon={BellRing} title={t("reminders.emptyTitle")} />
          }
        />
      ) : null}
    </div>
  );
}
