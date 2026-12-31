import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ReaderNotes } from "./ReaderNotes";
import { readSentence, type ReadCounts } from "./readSentence";

/**
 * Over the page of a document whose fields are not shown: how much of it was
 * read, on one line, and what may not be visible in it. What else there is to
 * say about the document comes after the line as `children`.
 */
export function ReadLines({
  counts,
  sheet,
  children,
}: {
  counts: ReadCounts;
  sheet: boolean;
  children?: ReactNode;
}) {
  const { t } = useTranslation("directions-intake");
  return (
    <div className="flex flex-col gap-s2">
      <div
        role="status"
        className="fs-14 flex flex-col gap-0.5 text-muted-foreground"
      >
        <p>{readSentence(counts, sheet, t)}</p>
        {children}
      </div>
      <ReaderNotes hidden={counts.hidden} sheet={sheet} />
    </div>
  );
}
