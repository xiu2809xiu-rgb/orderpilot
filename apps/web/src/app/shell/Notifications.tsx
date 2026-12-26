import {
  INBOX_ROLES,
  apiPath,
  workflowReminderSchema,
} from "@orderpilot/shared";
import { useQuery } from "@tanstack/react-query";
import { Bell } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { z } from "zod";
import { RecordLink } from "@/components/common/RecordLink";
import { Button } from "@/components/ui/button";
import { orderHref } from "@/features/directions/screens/home/homeLinks";
import { AdminNotices } from "@/features/governance/notices/AdminNotices";
import { useAdminNotices } from "@/features/governance/notices/useAdminNotices";
import { apiClient } from "@/lib/api/instance";
import { formatDay } from "@/lib/format";
import { KEEP_FRESH } from "@/lib/useListCount";
import { hasPermission, useSessionStore } from "@/stores/session";
import { Popover, PopoverContent, PopoverTrigger } from "./overlays/popover";

const NEXT = 5;

const remindersSchema = z.object({
  data: z.array(workflowReminderSchema),
  meta: z.object({ total: z.number(), samples: z.number() }),
});

// The bell sits in the entry bundle. The generated workflows client would pull
// every workflow command in with it, so it asks through the plain API client.
async function nextReminders(signal: AbortSignal) {
  const body = await apiClient.request<unknown>({
    method: "GET",
    url: apiPath(`/workflows/reminders?source=stored&pageSize=${String(NEXT)}`),
    signal,
  });
  return remindersSchema.parse(body);
}

/**
 * The role's reminders: a count on the bell and the next five in its popover.
 * They are of stored orders. The samples are never on the bell: the popover
 * says how many there are and links to them. For a person who decides
 * approvals, also what the administrator's role gained (#383), counted while
 * unread.
 */
export function Notifications() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const session = useSessionStore((state) => state.session);
  const role = session?.user.role;
  const hasInbox = INBOX_ROLES.some((inbox) => inbox === role);
  const decides = hasPermission(session, "approvals.decide");
  const reminders = useQuery({
    queryKey: ["bell-reminders"],
    queryFn: ({ signal }) => nextReminders(signal),
    meta: { address: "/workflows/reminders", whenChanged: "at once" },
    enabled: hasInbox,
    ...KEEP_FRESH,
  });
  const notices = useAdminNotices(decides);
  const total = reminders.data?.meta.total ?? 0;
  const samples = reminders.data?.meta.samples ?? 0;
  const unread = notices.data?.meta.unread ?? 0;
  const badge = total + unread;
  const shown = badge > 99 ? "99+" : String(badge);
  const close = () => {
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative dx-bar-icon"
          aria-label={
            unread > 0
              ? t("notifications.titleWithNotices", {
                  shown,
                  reminders: t("notifications.reminderCount", { count: total }),
                  notices: t("notifications.noticeCount", { count: unread }),
                })
              : total > 0
                ? t("notifications.titleCount", { count: total, shown })
                : t("notifications.title")
          }
        >
          <Bell className="size-4" aria-hidden="true" />
          {badge > 0 ? (
            <span
              aria-hidden="true"
              className="absolute -top-0.5 -right-0.5 min-w-4 rounded-full bg-primary px-1 text-center text-xs leading-4 font-medium text-primary-foreground tabular-nums"
            >
              {shown}
            </span>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        // Clear of the bar's lower edge: the bar is 56 px and its buttons sit inside it.
        sideOffset={14}
        collisionPadding={8}
        className="flex max-h-(--radix-popover-content-available-height) w-80 flex-col gap-s1"
      >
        <h2 className="shrink-0 text-sm font-medium">
          {t("notifications.title")}
        </h2>
        {decides ? <AdminNotices /> : null}
        {!hasInbox ? (
          <p className="text-sm text-muted-foreground">
            {t("notifications.noInbox")}
          </p>
        ) : reminders.isError ? (
          <p className="text-sm text-muted-foreground">
            {t("notifications.failed")}
          </p>
        ) : total === 0 ? (
          <p className="text-sm text-muted-foreground">
            {reminders.isPending
              ? t("shell.loading")
              : t("notifications.empty")}
          </p>
        ) : (
          <ul className="min-h-0 divide-y overflow-y-auto">
            {reminders.data?.data.map((reminder) => (
              <li key={reminder.id}>
                <RecordLink
                  to={orderHref(reminder.orderNo)}
                  onClick={close}
                  className="block rounded-sm py-1.5 hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                >
                  <span className="block text-sm">{reminder.message}</span>
                  <span className="block text-xs text-muted-foreground tabular-nums">
                    {t("notifications.due", {
                      date: formatDay(reminder.dueAt),
                    })}
                  </span>
                </RecordLink>
              </li>
            ))}
          </ul>
        )}
        {total + samples > 0 ? (
          <Link
            to="/workflows/reminders"
            onClick={close}
            className="inline-block shrink-0 text-sm font-medium text-primary underline-offset-4 hover:underline"
          >
            {total > 0
              ? t("notifications.seeAll", { count: total })
              : t("notifications.seeSamples", { count: samples })}
          </Link>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
