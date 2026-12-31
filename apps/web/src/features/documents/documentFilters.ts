import {
  CLASSIFIED_DOCUMENT_TYPES,
  DOCUMENT_FILTER_MAX,
  DOCUMENT_SEARCH_MIN,
  DOCUMENT_STATES,
  ROLES,
  type DocumentChoices,
} from "@orderpilot/shared";
import type { TFunction } from "i18next";
import { rangeSpec, type TableFilters } from "@/components/common";
import type { ListFilter } from "@/components/list-page";

/** What the address of the page may carry, as the API takes it (`documentListQuerySchema`). */
export const DOCUMENT_FILTERS = {
  state: DOCUMENT_STATES,
  type: CLASSIFIED_DOCUMENT_TYPES,
  company: /\S/,
  poNo: /[\p{L}\p{N}]/u,
  ...rangeSpec("documentDate"),
  storedBy: ROLES,
};

export const DOCUMENT_ADDRESS = {
  pageSize: 25,
  searchMin: DOCUMENT_SEARCH_MIN,
  filterMax: { company: DOCUMENT_FILTER_MAX, poNo: DOCUMENT_FILTER_MAX },
};

const asTheyAre = (values: readonly string[]) =>
  values.map((value) => ({ value, label: value }));

/**
 * The state in the bar, because it says what is left to do, and the rest under
 * More filters. Who stored a document is asked only where there is a choice:
 * today a person sees their own uploads alone.
 */
export function documentFilters(
  t: TFunction,
  choices: DocumentChoices | undefined,
  applied: TableFilters,
): ListFilter[] {
  const roles = choices?.storedBy ?? [];
  const filters: ListFilter[] = [
    {
      id: "state",
      label: t("filters.state"),
      allLabel: t("filters.allStates"),
      options: DOCUMENT_STATES.map((state) => ({
        value: state,
        label: t(`states.${state}`),
      })),
    },
    {
      id: "type",
      label: t("filters.type"),
      allLabel: t("filters.allTypes"),
      more: true,
      options: CLASSIFIED_DOCUMENT_TYPES.map((type) => ({
        value: type,
        label: t(`types.${type}`),
      })),
    },
    {
      id: "company",
      label: t("filters.company"),
      allLabel: t("filters.allCompanies"),
      kind: "lookup",
      more: true,
      options: asTheyAre(choices?.companies ?? []),
    },
    {
      id: "poNo",
      label: t("filters.poNo"),
      allLabel: t("filters.allPoNumbers"),
      kind: "lookup",
      more: true,
      options: asTheyAre(choices?.poNumbers ?? []),
    },
    {
      id: "documentDate",
      label: t("filters.documentDate"),
      kind: "range",
      more: true,
    },
  ];
  if (roles.length > 1 || applied.storedBy !== undefined) {
    filters.push({
      id: "storedBy",
      label: t("filters.storedBy"),
      allLabel: t("filters.allRoles"),
      more: true,
      options: roles.map((role) => ({
        value: role,
        label: t(`common:roles.${role}`),
      })),
      describe: (role) => t(`common:roles.${role}`),
    });
  }
  return filters;
}
