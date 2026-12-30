import { useId } from "react";
import { useTranslation } from "react-i18next";
import { SearchMenu } from "@/components/common/SearchMenu";
import { FilterField } from "./FilterField";
import type { OrderRow } from "../orderRow";

export interface CustomerOption {
  no: string;
  name: string;
}

/** The customers that appear in the orders, by Business Central number: the name is shown, never matched. */
export function customersOf(rows: readonly OrderRow[]): CustomerOption[] {
  const seen = new Map<string, string>();
  for (const row of rows) {
    if (!seen.has(row.customerNo)) {
      seen.set(row.customerNo, row.customerName ?? row.customerNo);
    }
  }
  return [...seen]
    .map(([no, name]) => ({ no, name }))
    .sort((a, b) => a.name.localeCompare(b.name, "en"));
}

/**
 * Many customers, so a list to search rather than a select. The number is what
 * is chosen and what goes in the address.
 */
export function CustomerFilter({
  options,
  value,
  onChange,
}: {
  options: readonly CustomerOption[];
  value: string | null;
  onChange: (customer: string | null) => void;
}) {
  const { t } = useTranslation("directions-orders");
  const id = useId();
  return (
    <FilterField label={t("filters.customer")} htmlFor={id}>
      <SearchMenu
        id={id}
        label={t("filters.customer")}
        value={value ?? ""}
        allLabel={t("filters.allCustomers")}
        options={options.map(({ no, name }) => ({
          value: no,
          label: name,
          code: no,
        }))}
        className="od-control"
        searchLabel={t("filters.customerSearch")}
        emptyLabel={t("filters.customerNone")}
        onChange={(no) => {
          onChange(no === "" ? null : no);
        }}
      />
    </FilterField>
  );
}
