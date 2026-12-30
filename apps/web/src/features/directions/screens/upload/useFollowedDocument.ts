import { useCallback } from "react";
import { useSearchParams } from "react-router";
import { z } from "zod";

/** The document being followed is in the address, so a reload resumes it. */
const DOCUMENT_PARAM = "document";
const documentIdSchema = z.uuid();
/** A link from Spark names the page it read: 1 to 9999, or it is ignored. */
const pageSchema = z.string().regex(/^[1-9][0-9]{0,3}$/);

/** The stored document the address names, the page of it a link asks for, and how to follow another one, or none. */
export function useFollowedDocument() {
  const [params, setParams] = useSearchParams();
  const id = documentIdSchema.safeParse(params.get(DOCUMENT_PARAM));
  const page = pageSchema.safeParse(params.get("page"));
  const follow = useCallback(
    (next: string | null) => {
      setParams(
        (current) => {
          const changed = new URLSearchParams(current);
          if (next) changed.set(DOCUMENT_PARAM, next);
          else changed.delete(DOCUMENT_PARAM);
          return changed;
        },
        // Following a stored document takes the place of the add form in the
        // history: Back from the reading page leaves it, instead of returning to a
        // form that still holds the file that was just stored.
        { replace: next !== null },
      );
    },
    [setParams],
  );
  return {
    followed: id.success ? id.data : null,
    startPage: page.success ? Number(page.data) : undefined,
    follow,
  };
}
