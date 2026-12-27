import { useId } from "react";
import { useTranslation } from "react-i18next";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  SORT_IDS,
  type OrdersQuery,
  type Sort,
  type SortDirection,
} from "../ordersQuery";
import { SORT_COLUMN } from "../sortWords";
import { FilterField } from "./FilterField";
import { RadioChoice } from "./RadioChoice";

/** The list's own order. A Select has no empty value, so it needs a name. */
const USUAL = "usual";
const WAYS: readonly SortDirection[] = ["asc", "desc"];

/**
 * How the list is sorted, by any field, whether or not that field's column is
 * on screen: the ship date never has a column of its own (`orderFit.ts`), so
 * this is the only way to sort by it. The two ways are said in the field's own
 * words, "Earliest first" or "A to Z", never as an arrow.
 */
export function SortField({
  sort,
  valueHidden,
  onChange,
}: {
  sort: Sort | null;
  /** The role may not see amounts: the order of hidden figures would give them away. */
  valueHidden: boolean;
  onChange: (patch: Partial<OrdersQuery>) => void;
}) {
  const { t } = useTranslation("directions-orders");
  const id = useId();
  const fields = SORT_IDS.filter((field) => field !== "amount" || !valueHidden);
  return (
    <div className="space-y-1">
      <FilterField label={t("sort.by")} htmlFor={id}>
        <Select
          value={sort?.id ?? USUAL}
          onValueChange={(value) => {
            const field = fields.find((one) => one === value);
            onChange({ sort: field ? { id: field, direction: "asc" } : null });
          }}
        >
          <SelectTrigger id={id} className="od-control w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={USUAL}>{t("sort.usual")}</SelectItem>
            {fields.map((field) => (
              <SelectItem key={field} value={field}>
                {t(SORT_COLUMN[field])}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FilterField>
      {sort ? (
        <RadioChoice<SortDirection>
          legendHidden
          legend={t("sort.way")}
          value={sort.direction}
          options={WAYS.map((way) => ({
            value: way,
            label: t(`sort.${way}.${sort.id}`),
          }))}
          onChange={(direction) => {
            if (direction) onChange({ sort: { id: sort.id, direction } });
          }}
        />
      ) : null}
    </div>
  );
}
