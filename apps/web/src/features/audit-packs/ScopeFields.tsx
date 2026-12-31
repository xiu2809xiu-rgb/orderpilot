import type { AuditPackScopeKind } from "@orderpilot/shared";
import { useMemo } from "react";
import { useWatch, type UseFormReturn } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { LookupField, SelectField, type LookupSearch } from "@/components/form";
import { ChoiceGroup } from "@/components/parts/ChoiceGroup";
import { Form } from "@/components/ui/form";
import {
  searchCustomers,
  searchVendors,
} from "@/features/orders/orderSearches";
import { monthsToPack } from "./months";
import { searchOrders } from "./orderSearch";
import type { ScopeChoice } from "./scopeChoice";

const SEARCHES: Readonly<
  Record<Exclude<AuditPackScopeKind, "month">, LookupSearch>
> = {
  customer: searchCustomers,
  vendor: searchVendors,
  order: searchOrders,
};

/** In the order that auditors ask in: the year first, then a sample of invoices. */
const KINDS = ["month", "customer", "vendor", "order"] as const;

/** The papers of what: its kind, and then which one. The pressed pill names the field under it. */
export function ScopeFields({ form }: { form: UseFormReturn<ScopeChoice> }) {
  const { t } = useTranslation("audit-packs");
  const kind = useWatch({ control: form.control, name: "kind" });
  const months = useMemo(() => monthsToPack(new Date()), []);
  return (
    <Form {...form}>
      <div className="flex flex-col gap-s2">
        <ChoiceGroup
          label={t("kind.label")}
          value={kind}
          onChange={(next) => {
            form.setValue("kind", next);
          }}
          options={KINDS.map((value) => ({ value, label: t(`kind.${value}`) }))}
          // Two by two on a phone, where the fourth would stand on a line alone.
          className="max-sm:grid max-sm:grid-cols-2"
        />
        {kind === "month" ? (
          <SelectField
            control={form.control}
            name="month"
            label={t("kind.month")}
            hideLabel
            placeholder={t("choose.month")}
            options={months}
          />
        ) : (
          <LookupField
            key={kind}
            control={form.control}
            name={kind}
            label={t(`kind.${kind}`)}
            hideLabel
            placeholder={t(`choose.${kind}`)}
            search={SEARCHES[kind]}
          />
        )}
      </div>
    </Form>
  );
}
