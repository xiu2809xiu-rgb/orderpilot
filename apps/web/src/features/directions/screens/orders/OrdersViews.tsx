import { Columns3, Inbox, ListTree, OctagonAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { VIEWS, type View, type ViewCounts } from "./ordersQuery";

const ICON = {
  all: ListTree,
  mine: Inbox,
  held: OctagonAlert,
  stage: Columns3,
} as const satisfies Record<View, unknown>;

/**
 * The four views across the top of the workspace. Each shows how many orders
 * it holds under the filters in force, so a number is what the tab opens. By
 * stage is the same orders laid out as a board, so it carries no count of its
 * own. Until the list has answered a grey block keeps the place of each count,
 * so that no name moves when they come. Needs me is left out for a role that
 * holds no tasks: it would always be empty.
 */
export function OrdersViews({
  view,
  counts,
  waiting,
  showMine,
  onChange,
}: {
  view: View;
  /** Null while the list has not answered: a count of nothing would say there are no orders. */
  counts: ViewCounts | null;
  /** The list is on its way. */
  waiting: boolean;
  showMine: boolean;
  onChange: (view: View) => void;
}) {
  const { t } = useTranslation("directions-orders");
  return (
    <Tabs
      value={view}
      onValueChange={(next) => {
        onChange(next as View);
      }}
    >
      <TabsList aria-label={t("views.label")} className="od-views">
        {VIEWS.filter((id) => id !== "mine" || showMine).map((id) => {
          const Icon = ICON[id];
          return (
            // No tab panel exists (the list below is shared by every view),
            // so the trigger's own `aria-controls` would point nowhere.
            <TabsTrigger
              key={id}
              value={id}
              aria-controls={undefined}
              className="od-view"
            >
              <span className="od-view-name fs-14">
                <Icon aria-hidden="true" className="size-4" />
                {t(`views.${id}`)}
              </span>
              {id === "stage" ? null : counts ? (
                <span className="od-view-count numeral">{counts[id]}</span>
              ) : waiting ? (
                // As wide as the count will be: three digits for All, two for
                // the others, 7 px each.
                <Skeleton
                  still
                  aria-hidden="true"
                  className={id === "all" ? "h-3 w-5.25" : "h-3 w-3.5"}
                />
              ) : null}
            </TabsTrigger>
          );
        })}
      </TabsList>
    </Tabs>
  );
}
