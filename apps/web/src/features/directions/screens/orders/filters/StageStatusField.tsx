import { useId } from "react";
import { useTranslation } from "react-i18next";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  fromStageStatus,
  stageStatusValue,
  type OrdersQuery,
} from "../ordersQuery";
import { LIFECYCLE_STAGES } from "../trackerParams";
import { FilterField } from "./FilterField";

/**
 * A stage of the lifecycle or one status of it, in one list with how many
 * orders each stage holds. Several statuses at once are chosen under More
 * filters, and this then says so.
 */
export function StageStatusField({
  query,
  counts,
  onChange,
}: {
  query: OrdersQuery;
  /** Null while the list has not answered: the stages then show no count. */
  counts: Record<string, number> | null;
  onChange: (patch: Partial<OrdersQuery>) => void;
}) {
  const { t } = useTranslation("directions-orders");
  const id = useId();
  const countOf = (stage: string) =>
    counts ? ` (${String(counts[stage] ?? 0)})` : "";
  return (
    <FilterField label={t("filters.stage")} htmlFor={id}>
      <Select
        value={stageStatusValue(query)}
        onValueChange={(value) => {
          onChange(fromStageStatus(value));
        }}
      >
        <SelectTrigger id={id} className="od-control w-full">
          <SelectValue placeholder={t("filters.severalStatuses")} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">
            {t("filters.allStages")}
            {countOf("all")}
          </SelectItem>
          {LIFECYCLE_STAGES.map((stage) => (
            <SelectGroup key={stage.id}>
              <SelectSeparator />
              <SelectLabel>
                {t(`list.stages.${stage.id}`)}
                {countOf(stage.id)}
              </SelectLabel>
              <SelectItem value={`stage:${stage.id}`}>
                {t("filters.wholeStage", {
                  stage: t(`list.stages.${stage.id}`),
                })}
              </SelectItem>
              {stage.statuses.map((code) => (
                <SelectItem key={code} value={`status:${code}`}>
                  {t(`list.statuses.${code}`, { defaultValue: code })}
                </SelectItem>
              ))}
            </SelectGroup>
          ))}
        </SelectContent>
      </Select>
    </FilterField>
  );
}
