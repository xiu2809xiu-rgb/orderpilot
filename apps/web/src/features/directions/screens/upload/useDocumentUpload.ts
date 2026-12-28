import {
  DOCUMENT_HEADERS,
  documentRoutes,
  type DocumentUpload,
} from "@orderpilot/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useRef, useState } from "react";
import { getDocumentsReadQueryKey } from "@/lib/api/generated/endpoints/documents/documents";
import { apiClient } from "@/lib/api/instance";
import { ApiError } from "@/lib/api/errors";
import { sendWithProgress } from "@/lib/api/send-with-progress";
import { kindOfName, maxMbOf, mediaTypeOf } from "./uploadRules";

/** A 10 MB file over a slow link needs longer than the client's 15 seconds. */
const UPLOAD_TIMEOUT_MS = 60_000;

/** The one file on its way, and how many of its bytes have left. */
export interface Sending {
  name: string;
  size: number;
  sent: number;
}

/**
 * Where the one file that was sent has got to. `refused` is a 4xx answer in
 * the API's envelope (its code is in the error); `failed` is anything else, and
 * offers Try again: the network, a timeout, a 5xx, an answer the app does not
 * understand.
 */
export type SendState =
  | { phase: "idle" }
  | ({ phase: "sending" } & Sending)
  | { phase: "stored"; document: DocumentUpload }
  /** `limitMb` is the limit of the kind that was sent, for the words of a 413. */
  | { phase: "refused"; error: ApiError; limitMb: number }
  | { phase: "failed"; error: unknown };

const IDLE: SendState = { phase: "idle" };

export interface DocumentSender {
  state: SendState;
  /** Sends the file. Resolves with the stored document, or with null when it was not stored. */
  send: (
    file: File,
    syntheticAttested: boolean,
  ) => Promise<DocumentUpload | null>;
  /** Stops the file that is on its way. One that has left whole is stored whatever this page does. */
  cancel: () => void;
  /** Forgets how the last one ended. The one on its way goes on. */
  reset: () => void;
}

/**
 * Sends one file to the API to be stored (P-18, step 1), and says how much of
 * it has left. The name travels percent-encoded because a header holds only
 * Latin-1, and the person's statement that the file is synthetic travels only
 * when it was made. The answer is the document as the page asks for it, so the
 * page shows it until it has asked itself. A page that was left meanwhile hears
 * nothing more: the file is stored, and Documents lists it.
 */
export function useDocumentUpload(): DocumentSender {
  const client = useQueryClient();
  const [state, setState] = useState<SendState>(IDLE);
  // The one on its way: a second press meanwhile is one request, not two.
  const running = useRef<{ stop: AbortController; whole: boolean } | null>(
    null,
  );

  const send = useCallback(
    async (file: File, syntheticAttested: boolean) => {
      if (running.current) return null;
      const stop = new AbortController();
      const run = { stop, whole: false };
      running.current = run;
      setState({
        phase: "sending",
        name: file.name,
        size: file.size,
        sent: 0,
      });
      // The page only offers kinds it knows, so the name always has one: PDF is the fallback.
      const kind = kindOfName(file.name) ?? "pdf";
      try {
        const answer = await apiClient.upload(
          {
            ...documentRoutes.upload,
            rawContentType: mediaTypeOf(kind),
            signal: stop.signal,
          },
          file,
          {
            headers: {
              [DOCUMENT_HEADERS.fileName]: encodeURIComponent(file.name),
              ...(syntheticAttested
                ? { [DOCUMENT_HEADERS.syntheticAttested]: "true" }
                : {}),
            },
            timeoutMs: UPLOAD_TIMEOUT_MS,
            send: sendWithProgress((sent) => {
              run.whole = sent >= file.size;
              setState((now) =>
                now.phase === "sending" ? { ...now, sent } : now,
              );
            }),
          },
        );
        client.setQueryData(
          getDocumentsReadQueryKey(answer.data.id),
          { data: answer.data },
          // Old at once, so the page asks as soon as it is there.
          { updatedAt: 0 },
        );
        setState({ phase: "stored", document: answer.data });
        return answer.data;
      } catch (error) {
        setState(
          stop.signal.aborted
            ? IDLE
            : // A 5xx or a proxy page is a fault to try again, not a refusal of this file.
              error instanceof ApiError &&
                error.status < 500 &&
                error.fromEnvelope
              ? { phase: "refused", error, limitMb: maxMbOf(kind) }
              : { phase: "failed", error },
        );
        return null;
      } finally {
        running.current = null;
      }
    },
    [client],
  );

  const cancel = useCallback(() => {
    const now = running.current;
    if (now && !now.whole) now.stop.abort();
  }, []);
  const reset = useCallback(() => {
    if (!running.current) setState(IDLE);
  }, []);

  return { state, send, cancel, reset };
}
