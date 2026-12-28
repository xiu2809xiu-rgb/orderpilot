import { isWorkingDocument, type DocumentStatus } from "@orderpilot/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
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

/**
 * Follows one stored document until its reading has finished (the id is in the
 * address, so a reload picks it up again), and starts a new run of a failed one.
 * Nothing is asked while there is no document yet, because its file is still on
 * its way. The retry is a mutation over the generated call, because orval makes
 * a query of a POST with no body.
 */
export function useDocumentReading(documentId: string | null) {
  const client = useQueryClient();
  const id = documentId ?? "";
  const query = useDocumentsRead(id, {
    query: {
      enabled: documentId !== null,
      refetchInterval: (q) =>
        isStillWorking(q.state.data?.data.status) ? READING_POLL_MS : false,
      retry: 1,
    },
  });
  const retry = useMutation({
    mutationFn: () => documentsRetry(id),
    onSuccess: () =>
      client.invalidateQueries({ queryKey: getDocumentsReadQueryKey(id) }),
  });
  return {
    query,
    retry: () => {
      retry.mutate();
    },
    retrying: retry,
  };
}
