import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Field } from "@/components/common/data-table/Field";
import { SearchMenu } from "@/components/common/SearchMenu";
import { cn } from "@/lib/utils";
import type { FilterOption } from "./types";

interface FilterLookupProps {
  label: string;
  allLabel: string;
  value: string;
  options: readonly FilterOption[];
  onChange: (value: string | undefined) => void;
  /** The field fills its column, as in the More filters popover. */
  showLabel?: boolean;
}

/** One filter whose list is too long to scan, such as the vendors, so it can be searched. */
export function FilterLookup({
  label,
  allLabel,
  value,
  options,
  onChange,
  showLabel = false,
}: FilterLookupProps) {
  const { t } = useTranslation("list-page");
  const id = useId();
  return (
    <Field label={label} htmlFor={id}>
      <SearchMenu
        id={id}
        label={label}
        value={value}
        allLabel={allLabel}
        options={options}
        className={cn("dt-control lp-lookup", showLabel && "lp-wide")}
        searchLabel={t("filters.lookupSearch", { label })}
        emptyLabel={t("filters.lookupEmpty")}
        onChange={(next) => {
          onChange(next || undefined);
        }}
      />
    </Field>
  );
}
