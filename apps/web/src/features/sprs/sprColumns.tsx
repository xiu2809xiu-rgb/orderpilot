import { singaporeDate, type SprRow } from "@orderpilot/shared";
import type { TFunction } from "i18next";
import {
  amountOf,
  MaskedColumnHeader,
  MaskedMoney,
  QuietDash,
  RecordLink,
  type DataTableColumn,
  type MaskReason,
} from "@/components/common";
import { BlockLines } from "@/components/common/BlockLines";
import { formatDay, formatQuantity } from "@/lib/format";
import { sprPageOf } from "./addresses";
import { SprItem } from "./SprItem";
import { SprStanding } from "./SprStanding";
import { standingInWords } from "./standingWords";

/** The number, and on a phone the item and the status that stand under it there. */
const NUMBER_BLOCKS = [
  "h-5 w-36 pointer-coarse:my-3",
  "h-4 w-44 md:hidden",
  "mt-0.5 h-6 w-40 rounded-(--radius-pill) md:hidden",
  "h-4 w-52 md:hidden",
];

/** The two lines of a cell that has a second one under its words. */
const two = (first: string, second: string) => (
  <BlockLines lines={[first, `h-4 ${second}`]} className="gap-0.5" />
);

/**
 * Six columns: which SPR, for what, and where it stands, those three first,
 * because they are what a phone shows of a row. Then how much, what it costs
 * and by when. What is asked for now and then waits behind Columns. On a phone
 * those last three wait there too: beside the one cell of a row there is room
 * for part of a column only. A role that sees no amounts reads why once, in the
 * head, and cannot sort by them.
 */
export function sprColumns(
  t: TFunction,
  amountReason: MaskReason | null,
  onPhone: boolean,
): DataTableColumn<SprRow>[] {
  return [
    {
      id: "recordNo",
      header: t("columns.recordNo"),
      cell: (row) => {
        const page = sprPageOf(row);
        return page ? (
          <RecordLink to={page} className="underline-offset-4 hover:underline">
            {row.recordNo}
          </RecordLink>
        ) : (
          row.recordNo
        );
      },
      placeholder: <BlockLines lines={NUMBER_BLOCKS} className="gap-0.5" />,
      exportValue: (row) => row.recordNo,
      sortable: true,
      hideable: false,
    },
    {
      id: "item",
      header: t("columns.item"),
      cell: (row) => <SprItem item={row.item} />,
      placeholder: two("h-5 w-44", "w-12"),
      exportValue: ({ item }) =>
        [item.no, item.description].filter(Boolean).join(" "),
      sortable: true,
    },
    {
      id: "state",
      header: t("columns.state"),
      cell: (row) => <SprStanding spr={row} />,
      placeholder: two("h-6 w-40 rounded-(--radius-pill)", "w-52"),
      exportValue: (row) => standingInWords(t, row),
      sortable: true,
    },
    {
      id: "quantity",
      header: t("columns.quantity"),
      cell: (row) => formatQuantity(row.quantity),
      exportValue: (row) => Number(row.quantity),
      kind: "number",
      sortable: true,
      defaultHidden: onPhone,
    },
    {
      id: "amount",
      header: t("columns.amount"),
      headerContent: amountReason ? (
        <MaskedColumnHeader label={t("columns.amount")} reason={amountReason} />
      ) : undefined,
      cell: (row) =>
        amountReason ? (
          <QuietDash />
        ) : (
          <MaskedMoney field={row.amount} currency={row.currencyCode} />
        ),
      exportValue: (row) =>
        amountOf(row.amount, row.currencyCode) ?? t("components:masked.hidden"),
      kind: "money",
      sortable: amountReason === null,
      defaultHidden: onPhone,
    },
    {
      id: "needBy",
      header: t("columns.needBy"),
      // Empty while a draft has no day yet.
      cell: ({ needBy }) => needBy && formatDay(needBy),
      exportValue: (row) => row.needBy,
      kind: "date",
      sortable: true,
      defaultHidden: onPhone,
    },
    {
      id: "vendor",
      header: t("columns.vendor"),
      cell: ({ vendor }) => (
        <span className="block max-w-48 truncate" title={vendor.name ?? ""}>
          {vendor.name ?? vendor.no}
        </span>
      ),
      exportValue: ({ vendor }) =>
        [vendor.no, vendor.name].filter(Boolean).join(" "),
      sortable: true,
      defaultHidden: true,
    },
    {
      id: "brand",
      header: t("columns.brand"),
      cell: (row) => row.item.brand,
      exportValue: (row) => row.item.brand,
      // The description starts with the brand, and the brand filter says it too.
      defaultHidden: true,
    },
    {
      id: "requestedBy",
      header: t("columns.requestedBy"),
      // Empty while it is a draft or only suggested: nobody has asked for it yet.
      cell: (row) => row.requestedBy,
      exportValue: (row) => row.requestedBy,
      defaultHidden: true,
    },
    {
      id: "requestedAt",
      header: t("columns.requestedAt"),
      cell: ({ requestedAt }) => requestedAt && formatDay(requestedAt),
      exportValue: ({ requestedAt }) =>
        requestedAt && singaporeDate(new Date(requestedAt)),
      kind: "date",
      sortable: true,
      defaultHidden: true,
    },
  ];
}
