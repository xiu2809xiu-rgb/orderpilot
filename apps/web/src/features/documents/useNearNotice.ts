import type { DocumentList } from "@orderpilot/shared";
import type { TFunction } from "i18next";
import { useState } from "react";
import type { TableQuery } from "@/components/common";
import type { RowsNotice } from "@/components/list-page";

interface DocumentAnswer {
  data?: DocumentList | undefined;
  /** Whether the rows are still those of the last question. */
  isPlaceholderData: boolean;
}

/**
 * What to say over rows that only come close to what was searched, or null.
 * The rows of the last answer stay on the screen until the next one is there,
 * and so do the words about them.
 */
export function useNearNotice(
  t: TFunction,
  list: DocumentAnswer,
  { search, filters }: TableQuery,
): RowsNotice | null {
  const near = list.data?.meta.close
    ? {
        about: JSON.stringify([search, filters]),
        // With a filter on, an exact match may exist outside it.
        within: Object.keys(filters).length > 0 ? "filters" : "all",
      }
    : null;
  const [said, setSaid] = useState(near);
  if (!list.isPlaceholderData && said?.about !== near?.about) setSaid(near);
  return (
    said && { text: t(`documents:close.${said.within}`), about: said.about }
  );
}
