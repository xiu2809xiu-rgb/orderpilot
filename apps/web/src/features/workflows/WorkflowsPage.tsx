import { taskKindSchema, type WorkflowTask } from "@orderpilot/shared";
import { CircleCheck } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";
import {
  DemoBadge,
  EmptyState,
  FilterChips,
  PageHeader,
  type FilterChip,
  type TableFilters,
} from "@/components/common";
import { ToggleChip } from "@/components/common/data-table/Field";
import { Button } from "@/components/ui/button";
import { HandedToYou } from "./HandedToYou";
import { InboxSection } from "./InboxSection";
import { MockBadges } from "./MockBadges";
import { RolePicker } from "./RolePicker";
import { TaskCard } from "./TaskCard";
import { useInboxRole } from "./useInboxRole";
import { useTaskLists } from "./useTaskList";
import { WorkflowNav } from "./WorkflowNav";

/**
 * The task inbox: a role's own, or any role's for the roles that oversee. The
 * tasks of stored orders come first and are the page's number, which is the
 * number in the menu. The samples stand apart below, under their own name.
 */
export default function WorkflowsPage() {
  // A row words its task from "directions-home", as Home does. Loaded here, it
  // arrives while the page first loads; left to the rows, it would hide a page
  // already on screen for a moment when they arrive.
  const { t } = useTranslation(["workflows", "common", "directions-home"]);
  const { role, mayPick, other, setRole } = useInboxRole();
  const [search, setSearch] = useSearchParams();
  const overdueOnly = search.get("overdue") === "true";
  const asked = taskKindSchema.safeParse(search.get("kind"));
  const kind = asked.success ? asked.data : undefined;

  function setFilters(filters: TableFilters) {
    setSearch(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.delete("overdue");
        next.delete("kind");
        if (filters.overdue === true) next.set("overdue", "true");
        if (typeof filters.kind === "string") next.set("kind", filters.kind);
        return next;
      },
      { replace: true },
    );
  }
  const filters: TableFilters = {
    ...(overdueOnly ? { overdue: true } : {}),
    ...(kind ? { kind } : {}),
  };
  const chips: FilterChip[] = [
    ...(kind ? [{ id: "kind", label: t(`task.kinds.${kind}`) }] : []),
  ];

  const { stored, samples } = useTaskLists({
    role,
    other,
    overdue: overdueOnly,
    kind,
  });
  const roleName = role ? t(`roles.${role}`, { ns: "common" }) : "";
  const card = (task: WorkflowTask) => (
    <TaskCard task={task} touch={role === "WAREHOUSE"} />
  );

  return (
    <div className="dx-sheet-wide dx-page">
      <PageHeader
        // One name for one page: the sidebar's "My tasks", unless the person looks at other roles.
        title={t(other ? "inbox.heading" : "inbox.myHeading")}
        description={
          other ? t("inbox.otherDescription") : t("inbox.ownDescription")
        }
        waiting={stored.isLoading ? "samples" : undefined}
        meta={
          <MockBadges
            mock={stored.isLoading ? false : stored.data?.meta.mock}
          />
        }
        {...(stored.isPending || stored.isError
          ? {}
          : {
              total: stored.data.meta.total,
              samples: stored.data.meta.samples,
            })}
      />
      <WorkflowNav />
      <HandedToYou />
      {mayPick && role !== undefined ? (
        <RolePicker value={role} onChange={setRole} />
      ) : null}
      <FilterChips chips={chips} filters={filters} onChange={setFilters} />
      {role === undefined ? (
        <EmptyState
          title={t("inbox.noInboxTitle")}
          description={t("inbox.noInboxDescription")}
        />
      ) : (
        <>
          <InboxSection
            title={
              other
                ? t("inbox.forRole", { role: roleName })
                : t("inbox.waitingOnYou")
            }
            actions={
              <ToggleChip
                checked={overdueOnly}
                onCheckedChange={(checked) => {
                  setFilters({ ...filters, overdue: checked });
                }}
              >
                {t("inbox.overdueOnly")}
              </ToggleChip>
            }
            query={stored}
            row={card}
            empty={
              <EmptyState
                icon={CircleCheck}
                title={t("inbox.emptyTitle")}
                description={
                  overdueOnly
                    ? t("inbox.emptyOverdue")
                    : t("inbox.emptyDescription")
                }
                action={
                  overdueOnly ? (
                    <Button
                      variant="outline"
                      className="min-h-11"
                      onClick={() => {
                        setFilters({});
                      }}
                    >
                      {t("inbox.showAll")}
                    </Button>
                  ) : undefined
                }
              />
            }
          />
          {stored.data && stored.data.meta.samples > 0 ? (
            <InboxSection
              title={t("samples.title")}
              description={t("samples.tasks")}
              actions={<DemoBadge kind="mock" />}
              query={samples}
              row={card}
              empty={null}
            />
          ) : null}
        </>
      )}
    </div>
  );
}
