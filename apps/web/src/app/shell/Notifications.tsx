import { apiPath, workflowNoticeSchema } from "@orderpilot/shared";
import { useQuery } from "@tanstack/react-query";
import { Bell } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { z } from "zod";
import { RecordLink } from "@/components/common/RecordLink";
import { Button } from "@/components/ui/button";
import { orderHref } from "@/features/directions/screens/home/homeLinks";
import { useAdminNotices } from "@/features/governance/notices/useAdminNotices";
import { noticeSubject } from "@/features/workflows/noticeSubject";
import { apiClient } from "@/lib/api/instance";
import { prefetch, whenIdle } from "@/lib/deferred";
import { formatDay } from "@/lib/format";
import { hasPermission, useSessionStore } from "@/stores/session";
import { AdminNotices, adminNoticesModule } from "./overlays/admin-notices";
import { Popover, PopoverContent, PopoverTrigger } from "./overlays/popover";

const NEXT = 5;

const sentSchema = z.object({
  data: z.array(workflowNoticeSchema),
  meta: z.object({ total: z.number() }),
});

// The bell sits in the entry bundle. The generated workflows client would pull
// every workflow command in with it, so it asks through the plain API client.
async function sentToMe(signal: AbortSignal) {
  const body = await apiClient.request<unknown>({
    method: "GET",
    url: apiPath(
      `/workflows/reminders/for-me?source=stored&pageSize=${String(NEXT)}`,
    ),
    signal,
  });
  return sentSchema.parse(body);
}

/**
 * The reminders and escalations that have gone out to this person or their
 * role about stored orders, on tasks still open: a count on the bell and the
 * newest five in its popover. It is the list the Reminders page opens with, and
 * they are counted alike. It asks for every role that reads the workflows, also
 * one with no inbox, because an escalation can go to any of them. What went out
 * about a sample is not counted: that page names it apart. For a person who
 * decides approvals the bell also shows what the administrator's role gained
 * (#383), and adds what they have not read to its number.
 */
export function Notifications() {
  const { t } = useTranslation(["common", "workflows"]);
  const [open, setOpen] = useState(false);
  const session = useSessionStore((state) => state.session);
  const mayGetOne = hasPermission(session, "workflows.read");
  const decides = hasPermission(session, "approvals.decide");
  const reminders = useQuery({
    queryKey: ["bell-reminders"],
    queryFn: ({ signal }) => sentToMe(signal),
    meta: {
      address: "/workflows/reminders",
      // A number while it is closed. Open it is a list, whose rows stay put.
      whenChanged: open ? "refresh" : "at once",
    },
    enabled: mayGetOne,
  });
  const notices = useAdminNotices(decides, open);
  useEffect(() => {
    if (!decides) return undefined;
    const get = () => {
      prefetch(adminNoticesModule);
    };
    // As the popover itself: when there is time for it, and at the opening
    // again in case it did not arrive.
    if (!open) return whenIdle(get);
    get();
    return undefined;
  }, [decides, open]);
  const total = reminders.data?.meta.total ?? 0;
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
        {!mayGetOne ? (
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
            {reminders.data?.data.map((reminder) => {
              const { number, href } = noticeSubject(reminder, orderHref);
              return (
                <li key={reminder.id}>
                  <RecordLink
                    to={href}
                    onClick={close}
                    className="block rounded-sm py-1.5 hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                  >
                    <span className="block text-sm">
                      {t(`workflows:forYou.messages.${reminder.kind}`, {
                        task: t(`workflows:task.kinds.${reminder.taskKind}`),
                        order: number,
                      })}
                    </span>
                    <span className="block text-xs text-muted-foreground tabular-nums">
                      {t("notifications.due", {
                        date: formatDay(reminder.dueAt),
                      })}
                    </span>
                  </RecordLink>
                </li>
              );
            })}
          </ul>
        )}
        {mayGetOne ? (
          <Link
            to="/workflows/reminders"
            onClick={close}
            className="inline-block shrink-0 text-sm font-medium text-primary underline-offset-4 hover:underline"
          >
            {total > 0
              ? t("notifications.seeAll", { count: total })
              : t("notifications.open")}
          </Link>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
