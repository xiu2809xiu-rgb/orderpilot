import { ArrowRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useUploadEntry } from "@/app/shell/demoParts";
// Its words are the ones of the Documents page, so a paper reads the same in both places.
import {
  documentTitle,
  documentType,
  foundBy,
} from "@/features/documents/documentNames";
import { cn } from "@/lib/utils";
import type { FoundPaper } from "./foundPapers";
import { SparkLink } from "./SparkLink";
import { SparkPageButton } from "./SparkPageButton";
import { documentAddress } from "./sparkPlaces";

const ROW =
  "fs-14 flex min-h-11 w-full items-center justify-between gap-3 py-2 text-left font-medium text-foreground";

/**
 * One paper that a search found: its number or the name of its file, what it
 * is, why the search found it, and whether the AI alone stands behind that. The
 * row opens the paper where this sign-in has the upload page, and is plain text
 * where it has not, as a chip is. A page that Spark read is shown under it.
 */
export function SparkPaperRow({ paper }: { paper: FoundPaper }) {
  const { t } = useTranslation(["documents", "directions-spark"]);
  const opens = useUploadEntry();
  const { id, found, pages } = paper;
  const { company, search = "", customerNo, orderNo } = found;
  const about = [documentType(t, found), company].filter(Boolean).join(", ");
  // The Documents page has a column for each of the two numbers. Here the
  // server names one only when the search found the paper by it.
  const why = [
    foundBy(t, found, search),
    customerNo && t("directions-spark:found.customer", { no: customerNo }),
    orderNo && t("directions-spark:found.order", { no: orderNo }),
  ]
    .filter(Boolean)
    .join(", ");
  const addressAt = (page: number | undefined) =>
    opens ? documentAddress(id, page) : null;
  const to = addressAt(pages[0]);
  // Read aloud in this order. The blanks keep the parts apart there, and draw nothing.
  const words = (
    <span className="grid min-w-0 grow grid-cols-[minmax(0,1fr)_auto] items-baseline gap-y-0.5 [overflow-wrap:anywhere]">
      <span>{documentTitle(found)}</span>{" "}
      {about === "" ? null : (
        <span className="fs-12 col-span-2 font-normal text-muted-foreground">
          {about}
        </span>
      )}{" "}
      {why === "" ? null : (
        <span className="fs-12 col-span-2 font-normal">{why}</span>
      )}{" "}
      {found.readByAi ? (
        <span className="fs-12 col-start-2 row-start-1 pl-3 font-normal text-muted-foreground">
          {t("readByAi")}
        </span>
      ) : null}
    </span>
  );
  return (
    <li className="border-t border-border">
      {to === null ? (
        <p title={found.name} className={ROW}>
          {words}
        </p>
      ) : (
        <SparkLink
          to={to}
          title={found.name}
          className={cn(
            ROW,
            "group outline-none transition-colors hover:text-accent-foreground focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-ring",
          )}
        >
          {words}
          <ArrowRight
            aria-hidden="true"
            className="size-4 shrink-0 text-muted-foreground transition-[color,translate] group-hover:translate-x-0.5 group-hover:text-accent-foreground"
          />
        </SparkLink>
      )}
      {pages.length === 0 ? null : (
        <div className="flex flex-col gap-1.5 pb-2">
          {pages.map((page) => (
            <SparkPageButton
              key={page}
              documentId={id}
              page={page}
              label={found.name}
              openTo={addressAt(page)}
            />
          ))}
        </div>
      )}
    </li>
  );
}
