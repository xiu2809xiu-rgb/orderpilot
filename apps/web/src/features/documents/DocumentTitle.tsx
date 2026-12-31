import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { DocumentListRow } from "@orderpilot/shared";
import { documentTitle, documentType, foundBy } from "./documentNames";

interface DocumentTitleProps {
  row: DocumentListRow;
  /** Undefined where the session cannot open the review page: the title is then plain text. */
  href: string | undefined;
  /** What the list was searched for. */
  search: string;
}

/** A document by its number, with what it is under it. The name of its file is the tooltip. */
export function DocumentTitle({ row, href, search }: DocumentTitleProps) {
  const { t } = useTranslation("documents");
  const title = documentTitle(row);
  const type = documentType(t, row);
  const found = foundBy(t, row, search);
  return (
    <div className="flex max-w-64 min-w-44 flex-col gap-0.5 break-words whitespace-normal max-md:max-w-[60vw] max-md:min-w-0">
      {href === undefined ? (
        <span title={row.name} className="font-semibold">
          {title}
        </span>
      ) : (
        <Link to={href} title={row.name}>
          {title}
        </Link>
      )}
      {type === null ? null : (
        <span className="text-xs text-muted-foreground">{type}</span>
      )}
      {found === null ? null : <span className="text-xs">{found}</span>}
    </div>
  );
}
