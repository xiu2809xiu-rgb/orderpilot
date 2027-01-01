import { SPR_STATES, type MasterDataFilters } from "@orderpilot/shared";
import type { TFunction } from "i18next";
import type { ListFilter } from "@/components/list-page";

/** No screen writes a draft yet, so a choice of these two would find nothing (#156). */
const OFFERED = SPR_STATES.filter(
  (state) => state !== "draft" && state !== "void",
);

/** What the address of the page may carry, as the API takes it (`sprQuerySchema`). */
export const SPR_FILTERS = {
  state: SPR_STATES,
  brand: null,
  vendorNo: null,
};

/**
 * The status in the bar, because it says whose move it is, and the rest under
 * More filters. The brands and the vendors are master data's: somebody who may
 * not read that has no `choices`, and gets the status alone.
 */
export function sprFilters(
  t: TFunction,
  choices: Pick<MasterDataFilters, "brands" | "vendors"> | undefined,
): ListFilter[] {
  const state: ListFilter = {
    id: "state",
    label: t("filters.state"),
    allLabel: t("filters.allStates"),
    options: OFFERED.map((value) => ({
      value,
      label: t(`components:sprStates.${value}`),
    })),
  };
  if (!choices) return [state];
  return [
    state,
    {
      id: "brand",
      label: t("filters.brand"),
      allLabel: t("filters.allBrands"),
      more: true,
      options: choices.brands.map((value) => ({ value, label: value })),
    },
    {
      id: "vendorNo",
      label: t("filters.vendor"),
      allLabel: t("filters.allVendors"),
      more: true,
      options: choices.vendors.map(({ no, name }) => ({
        value: no,
        label: name,
      })),
    },
  ];
}
