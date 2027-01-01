import { useCallback, useEffect, useState } from "react";
import { isOnPage, type FoundField } from "./foundFields";

/**
 * Which field is chosen, and which side still has to bring its twin into
 * view. `n` tells one choice from the next, so that choosing the same field
 * twice brings it into view twice.
 */
export interface Selection {
  readonly id: string;
  readonly n: number;
  readonly revealBox: boolean;
  readonly revealRow: boolean;
}

/**
 * The list and the boxes on the page light together, whichever is chosen. A
 * choice turns the page to the field's page. The twin of what was chosen is
 * brought into view once it exists: a box only exists when its page is drawn,
 * so it says so itself, and the row after a choice made on a box.
 */
export function useFieldSelection(startPage?: number) {
  const [selection, setSelection] = useState<Selection | null>(null);
  const [page, setPage] = useState(startPage ?? 1);
  // A link from Spark can ask for another page while this one is open.
  useEffect(() => {
    if (startPage !== undefined) setPage(startPage);
  }, [startPage]);

  const choose = useCallback((field: FoundField, from: "list" | "box") => {
    setSelection((before) => ({
      id: field.id,
      n: (before?.n ?? 0) + 1,
      revealBox: from === "list" && isOnPage(field),
      revealRow: from === "box",
    }));
    if (field.page !== null) setPage(field.page);
  }, []);

  const revealed = useCallback((what: "box" | "row", n: number) => {
    setSelection((now) =>
      now?.n === n
        ? {
            ...now,
            revealBox: what === "box" ? false : now.revealBox,
            revealRow: what === "row" ? false : now.revealRow,
          }
        : now,
    );
  }, []);

  /** No field is chosen any more: somebody asked to see something else. */
  const clear = useCallback(() => {
    setSelection(null);
  }, []);

  return { selection, page, setPage, choose, clear, revealed };
}
