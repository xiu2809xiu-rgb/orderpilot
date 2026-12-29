import { isWorkingDocument, type DocumentStatus } from "@orderpilot/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ApiError } from "@/lib/api/errors";
import {
  documentsRetry,
  getDocumentsReadQueryKey,
  useDocumentsRead,
} from "@/lib/api/generated/endpoints/documents/documents";

/** How often the server is asked how reading is going, until it has finished. */
export const READING_POLL_MS = 1_000;

/**
 * True while the server is still working on the document: keep asking. A
 * document at NEEDS_REVIEW is unfinished but nothing is moving any more, so
 * the poll stops there and the page asks for its fields once.
 */
export function isStillWorking(status: DocumentStatus | undefined): boolean {
  return status === undefined || isWorkingDocument(status);
}

/** The one answer for an upload that was removed, that is somebody else's or that never was: asking again changes nothing. */
export const isGone = (error: unknown): boolean =>
  error instanceof ApiError && error.status === 404;

/**
 * Follows one stored document until its reading has finished (the id is in the
 * address, so a reload picks it up again), and starts a new run of a failed one.
 * Nothing is asked while there is no document yet, because its file is still on
 * its way, nor again about one that is gone, also when a live update says that
 * some document has changed. While the server cannot say how it is, the page
 * keeps asking, and goes on by itself once it can. The retry is a mutation over
 * the generated call, because orval makes a query of a POST with no body.
 */
export function useDocumentReading(documentId: string | null) {
  const client = useQueryClient();
  const id = documentId ?? "";
  const query = useDocumentsRead(id, {
    query: {
      enabled: (q) => documentId !== null && !isGone(q.state.error),
      refetchInterval: (q) =>
        isStillWorking(q.state.data?.data.status) ? READING_POLL_MS : false,
      retry: (failures, error) => failures < 1 && !isGone(error),
    },
  });
  // With no answer yet, the query forgets why it failed each time it asks again.
  const [last, setLast] = useState<{ id: string; error: unknown }>();
  if (query.error !== null && query.error !== last?.error) {
    setLast({ id, error: query.error });
  }
  const failure =
    query.error ?? (query.isPending && last?.id === id ? last.error : null);
  const check = useMutation({ mutationFn: () => query.refetch() });
  const retry = useMutation({
    mutationFn: () => documentsRetry(id),
    onSuccess: () =>
      client.invalidateQueries({ queryKey: getDocumentsReadQueryKey(id) }),
  });
  return {
    /** As last answered. Nothing is known any more of one that is gone. */
    document: isGone(failure) ? undefined : query.data?.data,
    /** Why the server could not say how it is, until it can again. */
    failure,
    check: () => {
      check.mutate();
    },
    checking: check.isPending,
    retry: () => {
      retry.mutate();
    },
    retrying: retry,
  };
}
