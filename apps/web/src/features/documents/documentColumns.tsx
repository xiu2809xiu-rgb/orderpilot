import type { TFunction } from "i18next";
import { Link } from "react-router";
import type { DocumentListRow, DocumentState } from "@orderpilot/shared";
import {
  RelativeTime,
  StatusChip,
  type DataTableColumn,
  type StatusFamily,
} from "@/components/common";
import { sizeText } from "@/lib/sizeText";

/**
 * Unsupported has no family on purpose: it is finished and asks nothing, and
 * "done" draws a double tick that reads as success.
 */
export const STATE_FAMILY: Record<DocumentState, StatusFamily | undefined> = {
  uploaded: "draft",
  reading: "draft",
  needs_review: "waiting",
  confirmed: "ready",
  unsupported: undefined,
  failed: "blocked",
};

/** Where a row's review page is. */
export function reviewPath(uploadPath: string, id: string): string {
  return `${uploadPath}?document=${encodeURIComponent(id)}`;
}

/**
 * The five columns. `reviewHref` is undefined where the session cannot open the
 * review page, and the name is then plain text, never a link to a refusal.
 */
export function documentColumns(
  t: TFunction,
  reviewHref: ((row: DocumentListRow) => string) | undefined,
): DataTableColumn<DocumentListRow>[] {
  return [
    {
      id: "name",
      header: t("columns.name"),
      wrap: true,
      hideable: false,
      cell: (row) =>
        reviewHref ? (
          <Link
            to={reviewHref(row)}
            className="font-medium text-primary underline-offset-4 [overflow-wrap:anywhere] hover:underline"
          >
            {row.name}
          </Link>
        ) : (
          <span className="[overflow-wrap:anywhere]">{row.name}</span>
        ),
    },
    {
      id: "state",
      header: t("columns.state"),
      cell: (row) => {
        const family = STATE_FAMILY[row.state];
        return (
          <StatusChip {...(family ? { family } : {})}>
            {t(`states.${row.state}`)}
          </StatusChip>
        );
      },
    },
    {
      id: "uploaded",
      header: t("columns.uploaded"),
      kind: "date",
      cell: (row) => <RelativeTime value={row.createdAt} />,
    },
    {
      id: "kind",
      header: t("columns.kind"),
      cell: (row) => t(`kinds.${row.kind ?? "unknown"}`),
    },
    {
      id: "size",
      header: t("columns.size"),
      kind: "number",
      cell: (row) => sizeText(t, row.byteSize),
    },
  ];
}
