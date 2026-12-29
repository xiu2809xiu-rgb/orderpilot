import type { OrderSource, WorkflowNotice } from "@orderpilot/shared";
import { BellRing } from "lucide-react";
import { useTranslation } from "react-i18next";
import { EmptyState, RecordLink, StatusBadge } from "@/components/common";
import { Fold } from "@/components/parts/Fold";
import { useWorkflowsNoticesForMe } from "@/lib/api/generated/endpoints/workflows/workflows";
import { KEEP_FRESH } from "@/lib/useListCount";
import { useOrderLinks } from "@/features/directions/screens/home/homeLinks";
import { formatDate, formatDateTime } from "./format";
import { InboxSection } from "./InboxSection";
import { QueryBoundary } from "./QueryBoundary";

/** The most the route gives. Nobody should have anything like this many open. */
const MAX_SHOWN = 200;

const TONES = { REMINDER: "info", ESCALATION: "danger" } as const;

/**
 * What has gone out to this person or their role, on tasks still open: about
 * stored orders, which is also the number on the bell, or about the samples.
 */
export function useSentToMe(source: OrderSource) {
  return useWorkflowsNoticesForMe(
    { source, pageSize: MAX_SHOWN },
    { query: KEEP_FRESH },
  );
}

function NoticeRow({ notice }: { notice: WorkflowNotice }) {
  const { t } = useTranslation("workflows");
  const links = useOrderLinks();
  return (
    <li className="flex flex-col gap-1 py-s2 sm:flex-row sm:items-center sm:gap-s3">
      <div className="min-w-0 flex-1 space-y-1">
        <p className="font-medium">
          {t(`forYou.messages.${notice.kind}`, {
            task: t(`task.kinds.${notice.taskKind}`),
            order: notice.orderNo,
          })}
        </p>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
          <RecordLink
            to={links.order(notice.orderNo)}
            className="inline-flex items-center font-mono text-primary underline-offset-4 hover:underline pointer-coarse:min-h-11"
          >
            {notice.orderNo}
          </RecordLink>
          <span>
            {t("reminders.dueOn", { date: formatDate(notice.dueAt) })}
          </span>
          <span>
            {t("forYou.sentOn", { date: formatDateTime(notice.sentAt) })}
          </span>
        </p>
      </div>
      <span className="shrink-0">
        <StatusBadge tone={TONES[notice.kind]}>
          {t(`forYou.kinds.${notice.kind}`)}
        </StatusBadge>
      </span>
    </li>
  );
}

/** What went out about the demo's samples: counted apart, and closed until somebody asks for it. */
function AboutSamples({ count }: { count: number }) {
  const { t } = useTranslation("workflows");
  const query = useSentToMe("sample");
  return (
    <Fold summary={t("forYou.aboutSamples", { count })} className="mt-s2">
      <QueryBoundary query={query}>
        <ul className="divide-y divide-border">
          {query.data?.data.map((notice) => (
            <NoticeRow key={notice.id} notice={notice} />
          ))}
        </ul>
      </QueryBoundary>
    </Fold>
  );
}

/**
 * The reminders and escalations that have really gone out to this person or
 * their role: the main thing of the Reminders page, whichever role they have.
 */
export function RemindersForYou({
  sent,
}: {
  sent: ReturnType<typeof useSentToMe>;
}) {
  const { t } = useTranslation("workflows");
  const samples = sent.data?.meta.samples ?? 0;
  return (
    <InboxSection
      title={t("forYou.title")}
      description={t("forYou.description")}
      query={sent}
      row={(notice) => <NoticeRow notice={notice} />}
      empty={
        <EmptyState
          icon={BellRing}
          title={t("reminders.emptyTitle")}
          description={t("reminders.emptyDescription")}
        />
      }
      foot={samples > 0 ? <AboutSamples count={samples} /> : null}
    />
  );
}
