import { singaporeDate, type DocumentListRow } from "@orderpilot/shared";
import type { TFunction } from "i18next";
import { RelativeTime, type DataTableColumn } from "@/components/common";
import { BlockLines } from "@/components/common/BlockLines";
import { formatDay } from "@/lib/format";
import { sizeText } from "@/lib/sizeText";
import { DocumentAmount } from "./DocumentAmount";
import { DocumentCompany } from "./DocumentCompany";
import { amountOf, documentInWords, onlyReadByAi } from "./documentNames";
import { DocumentOrder } from "./DocumentOrder";
import { DocumentStanding } from "./DocumentStanding";
import { DocumentTitle } from "./DocumentTitle";

/** Where a row's review page is. */
export function reviewPath(uploadPath: string, id: string): string {
  return `${uploadPath}?document=${encodeURIComponent(id)}`;
}

interface DocumentColumnsOptions {
  /** Undefined where the session cannot open the review page: no link ever leads to a refusal. */
  reviewHref: ((row: DocumentListRow) => string) | undefined;
  opensOrders: boolean;
  search: string;
}

/** The title and its type, and on a phone the company and the state that stand under them there. */
const TITLE_BLOCKS = [
  "h-5 w-28 pointer-coarse:my-3",
  "h-4 w-40",
  "h-4 w-32 md:hidden",
  "h-6 w-18 rounded-(--radius-pill) md:hidden",
];

/** A column that says the same on the page and in an export. */
const asShown = (value: (row: DocumentListRow) => string | null) => ({
  cell: value,
  exportValue: value,
});

/**
 * Six columns that tell one document from the next, the title, the company and
 * the state first, because those three are what a phone shows of a row. They fit
 * a laptop 1366 px wide. What is asked for now and then (when it came in, the PO
 * number apart, the file and who stored it) waits behind Columns.
 */
export function documentColumns(
  t: TFunction,
  { reviewHref, opensOrders, search }: DocumentColumnsOptions,
): DataTableColumn<DocumentListRow>[] {
  return [
    {
      id: "name",
      header: t("columns.name"),
      cell: (row) => (
        <DocumentTitle row={row} href={reviewHref?.(row)} search={search} />
      ),
      placeholder: <BlockLines lines={TITLE_BLOCKS} className="gap-0.5" />,
      exportValue: (row) => documentInWords(t, row),
      hideable: false,
    },
    {
      id: "company",
      header: t("columns.company"),
      cell: (row) => <DocumentCompany row={row} />,
      exportValue: (row) =>
        [row.customerNo, row.company].filter(Boolean).join(" "),
    },
    {
      id: "state",
      header: t("columns.state"),
      cell: (row) => <DocumentStanding row={row} />,
      exportValue: (row) => {
        const state = t(`states.${row.state}`);
        return onlyReadByAi(row) ? t("stateReadByAi", { state }) : state;
      },
    },
    {
      id: "documentDate",
      header: t("columns.documentDate"),
      kind: "date",
      cell: (row) => row.documentDate && formatDay(row.documentDate),
      exportValue: (row) => row.documentDate,
    },
    {
      id: "amount",
      header: t("columns.amount"),
      kind: "money",
      cell: (row) => <DocumentAmount row={row} />,
      exportValue: (row) => (row.amount?.masked ? t("hidden") : amountOf(row)),
    },
    {
      id: "order",
      header: t("columns.order"),
      cell: (row) => (
        <DocumentOrder orderNo={row.orderNo} opens={opensOrders} />
      ),
      exportValue: (row) => row.orderNo,
    },
    {
      id: "uploaded",
      header: t("columns.uploaded"),
      kind: "date",
      cell: (row) => <RelativeTime value={row.createdAt} />,
      exportValue: (row) => singaporeDate(new Date(row.createdAt)),
      defaultHidden: true,
    },
    {
      id: "poNo",
      header: t("columns.poNo"),
      ...asShown((row) => row.poNo),
      defaultHidden: true,
    },
    {
      id: "file",
      header: t("columns.file"),
      cell: (row) => (
        <span className="block max-w-64 truncate" title={row.name}>
          {row.name}
        </span>
      ),
      exportValue: (row) => row.name,
      defaultHidden: true,
    },
    {
      id: "kind",
      header: t("columns.kind"),
      ...asShown((row) => t(`kinds.${row.kind ?? "unknown"}`)),
      defaultHidden: true,
    },
    {
      id: "size",
      header: t("columns.size"),
      kind: "number",
      ...asShown((row) => sizeText(t, row.byteSize)),
      defaultHidden: true,
    },
    {
      id: "storedBy",
      header: t("columns.storedBy"),
      ...asShown((row) => row.storedBy && t(`common:roles.${row.storedBy}`)),
      defaultHidden: true,
    },
  ];
}
