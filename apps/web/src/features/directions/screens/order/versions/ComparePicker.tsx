import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Field } from "@/components/common/data-table/Field";
import { SelectMenu } from "@/components/common/SelectMenu";
import { fromOptions, toOptions, type VersionPair } from "./versionsModel";

/**
 * The two PO versions to compare, in two selects: the earlier one can be any
 * but the current one, and the later one is above it. Choosing an earlier
 * version at or above the later one moves the later one up by itself.
 */
export function ComparePicker({
  pair,
  current,
  onChoose,
}: {
  pair: VersionPair;
  current: number;
  onChoose: (choice: Partial<VersionPair>) => void;
}) {
  const { t } = useTranslation("directions-orders");
  const id = useId();
  const option = (n: number) => ({
    value: String(n),
    label: t("order.versions.row", { n }),
  });
  return (
    <div className="flex flex-wrap items-end gap-s2">
      <Field label={t("order.versions.compareFrom")} htmlFor={`${id}-from`}>
        <SelectMenu
          id={`${id}-from`}
          value={String(pair.from)}
          options={fromOptions(current).map(option)}
          onChange={(from) => {
            onChoose({ from: Number(from) });
          }}
        />
      </Field>
      <Field label={t("order.versions.compareTo")} htmlFor={`${id}-to`}>
        <SelectMenu
          id={`${id}-to`}
          value={String(pair.to)}
          options={toOptions(pair.from, current).map(option)}
          onChange={(to) => {
            onChoose({ to: Number(to) });
          }}
        />
      </Field>
    </div>
  );
}
