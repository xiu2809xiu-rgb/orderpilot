import { useTranslation } from "react-i18next";
import { FilterChips, type TableQuery } from "@/components/common";

/**
 * The state chip of the queue, drawn under the toolbar (the table's applied
 * slot), so the order on the page is the toolbar, the chips, then the table.
 * With every state shown there is no chip.
 */
export function ExceptionChips({
  state,
  query,
  setQuery,
}: {
  state: "OPEN" | "RESOLVED" | "ALL";
  query: TableQuery;
  setQuery: (query: TableQuery) => void;
}) {
  const { t } = useTranslation("exceptions");
  return (
    <FilterChips
      chips={
        state === "ALL"
          ? []
          : [{ id: "state", label: t(`list.state.${state}`) }]
      }
      filters={query.filters}
      onChange={(filters) => {
        setQuery({
          ...query,
          page: 1,
          filters: "state" in filters ? filters : { ...filters, state: "ALL" },
        });
      }}
    />
  );
}
