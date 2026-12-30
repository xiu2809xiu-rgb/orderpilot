import {
  ORDER_CAPTURE_STATES,
  ORDER_SOURCES,
  type OrderCaptureState,
  type OrderSource,
} from "@orderpilot/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Fold } from "@/components/parts/Fold";
import { statusCodes, type OrdersQuery } from "../ordersQuery";
import { RadioChoice } from "./RadioChoice";
import { StatusChips } from "./StatusChips";

/** One of these filters narrows the list, and nothing above them in the panel says which. */
const inForce = (query: OrdersQuery): boolean =>
  statusCodes(query.status).length > 1 ||
  query.entry !== null ||
  query.source !== null;

/**
 * The filters few people need: several statuses at once, how an order was
 * entered and where it came from. They are folded away, and stand open from
 * the start when one of them is on, so that nothing narrows the list unseen.
 */
export function MoreFilters({
  query,
  onChange,
}: {
  query: OrdersQuery;
  onChange: (patch: Partial<OrdersQuery>) => void;
}) {
  const { t } = useTranslation("directions-orders");
  // Only as the panel opens: taking the last one off must not fold them away under a hand.
  const [open] = useState(() => inForce(query));
  return (
    <Fold summary={t("filters.more")} open={open}>
      <div className="of-groups pt-4">
        <StatusChips query={query} onChange={onChange} />
        <RadioChoice<OrderCaptureState>
          legend={t("filters.entry")}
          anyLabel={t("filters.any")}
          value={query.entry}
          options={ORDER_CAPTURE_STATES.map((state) => ({
            value: state,
            label: t(`entry.${state}`),
          }))}
          onChange={(entry) => {
            onChange({ entry });
          }}
        />
        <RadioChoice<OrderSource>
          legend={t("filters.source")}
          anyLabel={t("filters.any")}
          value={query.source}
          options={ORDER_SOURCES.map((source) => ({
            value: source,
            label: t(`source.${source}`),
          }))}
          onChange={(source) => {
            onChange({ source });
          }}
        />
      </div>
    </Fold>
  );
}
