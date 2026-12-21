import {
  DOCUMENT_HEADERS,
  documentRoutes,
  type DocumentUpload,
} from "@orderpilot/shared";
import { useCallback, useRef, useState } from "react";
import { apiClient } from "@/lib/api/instance";
import { ApiError } from "@/lib/api/errors";
import { kindOfName, maxMbOf, mediaTypeOf } from "./uploadRules";

/** A 10 MB file over a slow link needs longer than the client's 15 seconds. */
const UPLOAD_TIMEOUT_MS = 60_000;

/**
 * Where the one file that was sent has got to. `refused` is a 4xx answer in
 * the API's envelope (its code is in the error); `failed` is anything else, and
 * offers Try again: the network, a timeout, a 5xx, an answer the app does not
 * understand.
 */
export type SendState =
  | { phase: "idle" }
  | { phase: "sending"; name: string }
  | { phase: "stored"; document: DocumentUpload }
  /** `limitMb` is the limit of the kind that was sent, for the words of a 413. */
  | { phase: "refused"; error: ApiError; limitMb: number }
  | { phase: "failed"; error: unknown };

export interface DocumentSender {
  state: SendState;
  /** Sends the file. Resolves with the stored document, or null when it was refused or failed. */
  send: (
    file: File,
    syntheticAttested: boolean,
  ) => Promise<DocumentUpload | null>;
  reset: () => void;
}

/**
 * Sends one file to the API to be stored (P-18, step 1). The name travels
 * percent-encoded because `fetch` throws on a header outside Latin-1, and the
 * person's statement that the file is synthetic travels only when it was made.
 */
export function useDocumentUpload(): DocumentSender {
  const [state, setState] = useState<SendState>({ phase: "idle" });
  // A second press while the first is on its way is one request, not two.
  const busy = useRef(false);

  const send = useCallback(async (file: File, syntheticAttested: boolean) => {
    if (busy.current) return null;
    busy.current = true;
    setState({ phase: "sending", name: file.name });
    // The page only offers kinds it knows, so the name always has one: PDF is the fallback.
    const kind = kindOfName(file.name) ?? "pdf";
    try {
      const answer = await apiClient.upload(
        { ...documentRoutes.upload, rawContentType: mediaTypeOf(kind) },
        file,
        {
          headers: {
            [DOCUMENT_HEADERS.fileName]: encodeURIComponent(file.name),
            ...(syntheticAttested
              ? { [DOCUMENT_HEADERS.syntheticAttested]: "true" }
              : {}),
          },
          timeoutMs: UPLOAD_TIMEOUT_MS,
        },
      );
      setState({ phase: "stored", document: answer.data });
      return answer.data;
    } catch (error) {
      setState(
        // A 5xx or a proxy page is a fault to try again, not a refusal of this file.
        error instanceof ApiError && error.status < 500 && error.fromEnvelope
          ? { phase: "refused", error, limitMb: maxMbOf(kind) }
          : { phase: "failed", error },
      );
      return null;
    } finally {
      busy.current = false;
    }
  }, []);

  const reset = useCallback(() => {
    if (!busy.current) setState({ phase: "idle" });
  }, []);

  return { state, send, reset };
}
