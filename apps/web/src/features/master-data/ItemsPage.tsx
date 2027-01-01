import {
  ITEM_AVAILABILITIES,
  ITEM_CATEGORY_CODES,
  STOCK_COVER_BANDS,
  type ItemRow,
} from "@orderpilot/shared";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  apiParams,
  maskedColumnReason,
  useUrlQuery,
  type TableQuery,
} from "@/components/common";
import { ListPage, type ListFilter } from "@/components/list-page";
import {
  masterDataItems,
  useMasterDataFilters,
  useMasterDataItems,
} from "@/lib/api/generated/endpoints/master-data/master-data";
import type { MasterDataItemsParams } from "@/lib/api/generated/model";
import { ITEM_SORTABLE, itemColumns } from "./itemColumns";
import { readOnlyActions } from "./listActions";

const URL_FILTERS = {
  brand: null,
  category: ITEM_CATEGORY_CODES,
  vendor: null,
  availability: ITEM_AVAILABILITIES,
  cover: STOCK_COVER_BANDS,
};

const SHORT_FIRST = { columnId: "availability", direction: "asc" } as const;

/** A role that cannot see prices cannot sort by them, whatever the address says. */
function withoutPriceSort(query: TableQuery, priceHidden: boolean): TableQuery {
  return priceHidden && query.sort?.columnId === "unitPrice"
    ? { ...query, sort: null }
    : query;
}

const ACTIONS = readOnlyActions<ItemRow>();

/**
 * Every item with its stock, the short ones first until the viewer sorts them.
 * Read-only, because Business Central stays the system of record.
 */
export default function ItemsPage() {
  const { t } = useTranslation(["master-data", "list-page", "form"]);
  const [asked, setQuery] = useUrlQuery(URL_FILTERS, { pageSize: 25 });
  // The server ignores a price sort for a role that cannot see prices, so the
  // first request may carry it. Once the rows say prices are masked, the page
  // stops showing and sending it.
  const [priceHidden, setPriceHidden] = useState(false);
  const query = useMemo(
    () => withoutPriceSort(asked, priceHidden),
    [asked, priceHidden],
  );
  const params: MasterDataItemsParams = apiParams(
    query,
    ITEM_SORTABLE,
    SHORT_FIRST,
  );
  const list = useMasterDataItems(params, {
    query: { placeholderData: (previous) => previous },
  });
  const masked = list.data?.data[0]?.unitPrice.masked;
  if (masked !== undefined && masked !== priceHidden) setPriceHidden(masked);
  const options = useMasterDataFilters().data?.data;
  const rows = list.data?.data;
  const priceReason = useMemo(
    () => maskedColumnReason((rows ?? []).map((row) => row.unitPrice)),
    [rows],
  );
  const columns = useMemo(
    () => itemColumns(t, priceHidden, priceReason),
    [t, priceHidden, priceReason],
  );
  const filters = useMemo<ListFilter[]>(
    () => [
      {
        id: "brand",
        label: t("items.filters.brand"),
        allLabel: t("items.filters.allBrands"),
        options: (options?.brands ?? []).map((brand) => ({
          value: brand,
          label: brand,
        })),
      },
      {
        id: "category",
        label: t("items.filters.category"),
        allLabel: t("items.filters.allCategories"),
        options: ITEM_CATEGORY_CODES.map((code) => ({
          value: code,
          label: t(`categories.${code}`),
        })),
      },
      {
        id: "availability",
        label: t("items.filters.availability"),
        allLabel: t("items.filters.allAvailability"),
        options: ITEM_AVAILABILITIES.map((code) => ({
          value: code,
          label: t(`availability.${code}`),
        })),
      },
      {
        id: "vendor",
        label: t("items.filters.vendor"),
        allLabel: t("items.filters.allVendors"),
        more: true,
        options: (options?.vendors ?? []).map((vendor) => ({
          value: vendor.no,
          label: vendor.name,
        })),
      },
      {
        id: "cover",
        label: t("items.filters.cover"),
        allLabel: t("items.filters.allCover"),
        more: true,
        options: STOCK_COVER_BANDS.map((band) => ({
          value: band,
          label: t(`items.cover.${band}`),
        })),
      },
    ],
    [t, options],
  );

  return (
    <ListPage
      tableId="master-data-items"
      title={t("items.title")}
      demo="mockBusinessCentral"
      caption={t("items.caption")}
      columns={columns}
      rowKey={(row) => row.no}
      rowHref={(row) => `/master-data/items/${row.no}`}
      query={query}
      onQueryChange={setQuery}
      list={list}
      filters={filters}
      actions={ACTIONS}
      loadPage={(page) => masterDataItems({ ...params, page, pageSize: 200 })}
      exportOptions={{ fileName: "items" }}
      empty={{
        title: t("items.emptyTitle"),
        description: t("emptyDescription"),
      }}
    />
  );
}
