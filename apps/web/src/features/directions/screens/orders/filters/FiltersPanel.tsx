import { ListFilter } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { CountBadge } from "@/components/common/CountBadge";
import { SideSheet } from "@/components/common/SideSheet";
import { Button } from "@/components/ui/button";
import { SheetTitle } from "@/components/ui/sheet";
import { NO_FILTERS } from "../ordersQuery";
import type { OrdersWorkspace } from "../useOrdersWorkspace";
import { CustomerFilter } from "./CustomerFilter";
import { DateRangeField } from "./DateRangeField";
import "./filters.css";
import { MoreFilters } from "./MoreFilters";
import { ShowOnly } from "./ShowOnly";
import { SortField } from "./SortField";
import { StageStatusField } from "./StageStatusField";
import { ViewFolds } from "./ViewFolds";

/**
 * Every filter but the search, and how the list is laid out, behind one button
 * that says how many filters are on. A choice changes the list at once: the
 * button at the foot only counts what it leaves and closes the panel, so there
 * is nothing to apply and nothing to lose.
 */
export function FiltersPanel({
  w,
  warningId,
}: {
  w: OrdersWorkspace;
  /** The id of what is wrong with the filters, in words beside the button, when something is. */
  warningId?: string | undefined;
}) {
  const { t } = useTranslation("directions-orders");
  const [open, setOpen] = useState(false);
  const { query, change } = w;
  const ready = w.status === "ready";
  const count = w.filtered.length;
  const active = w.chips.length;
  return (
    <SideSheet
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button variant="outline" aria-describedby={warningId}>
          {/* On a phone the count takes its picture's room, so the search beside it keeps its own. */}
          <ListFilter
            aria-hidden="true"
            className={active > 0 ? "max-md:hidden" : undefined}
          />
          {t("filters.panel")}{" "}
          <CountBadge
            count={active}
            className="numeral od-count"
            label={t("filters.panelOn", { count: active })}
          />
        </Button>
      }
      region={t("filters.region")}
      head={
        <SheetTitle className="fs-20 font-semibold">
          {t("filters.panel")}
        </SheetTitle>
      }
      foot={
        <>
          <Button
            onClick={() => {
              setOpen(false);
            }}
          >
            {ready ? t("filters.show", { count }) : t("filters.showAny")}
          </Button>
          <Button
            variant="ghost"
            className="-mr-4 ml-auto"
            aria-disabled={active === 0 || undefined}
            onClick={() => {
              if (active > 0) change(NO_FILTERS);
            }}
          >
            {t("filters.clear")}
          </Button>
          {/* The list behind the panel is out of a screen reader's reach, so the panel says what is left in it. */}
          <span role="status" className="sr-only">
            {ready ? t("table.showing", { count }) : ""}
          </span>
        </>
      }
    >
      <div className="of-groups">
        <ShowOnly query={query} onChange={change} />
        <StageStatusField
          query={query}
          counts={ready ? w.stageCounts : null}
          onChange={change}
        />
        <CustomerFilter
          options={w.customers}
          value={query.customer}
          onChange={(customer) => {
            change({ customer });
          }}
        />
        <DateRangeField from={query.from} to={query.to} onChange={change} />
        <MoreFilters query={query} onChange={change} />
      </div>
      <div className="of-groups of-view">
        <SortField
          sort={w.sort}
          valueHidden={w.valueHidden}
          onChange={change}
        />
        <ViewFolds query={query} table={w.table} onApply={change} />
      </div>
    </SideSheet>
  );
}
