import {
  DOCUMENT_FILE_MEDIA_TYPE,
  DOCUMENT_LIMITS,
  documentFilePath,
} from "@orderpilot/shared";
import { kindOfName, mediaTypeOf } from "../uploadRules";
import { useQuery } from "@tanstack/react-query";
import { apiClient } from "@/lib/api/instance";

/** Where the downloaded bytes of one document are kept, in the query cache and nowhere else. */
export const documentFileKey = (documentId: string) =>
  ["document-file", documentId] as const;

/** The media type the file route answers with for a name: a picture's own, or the PDF's. */
export function fileMediaTypeOf(name: string): string {
  const kind = kindOfName(name);
  return kind === "png" || kind === "jpeg"
    ? mediaTypeOf(kind)
    : DOCUMENT_FILE_MEDIA_TYPE;
}

/**
 * The stored PDF of a read document, as bytes, through the one API client: an
 * expired sign-in is refreshed and every failure carries its trace id.
 *
 * - `staleTime: Infinity`: the bytes at a document never change (ADR 0075) and
 *   the server checks their SHA-256 before it sends them.
 * - `gcTime: 0`: a file with prices is not kept once nothing shows it. Another
 *   person at the same tab is never shown it either: adoptSession puts every
 *   query on screen back to loading before the new person is drawn.
 * - `retry: false`: Try again is the person's to press.
 */
export function useDocumentFile(documentId: string, name = "") {
  return useQuery({
    queryKey: documentFileKey(documentId),
    queryFn: ({ signal }) =>
      apiClient.download(documentFilePath(documentId), {
        mediaType: fileMediaTypeOf(name),
        maxBytes: DOCUMENT_LIMITS.maxBytes,
        signal,
      }),
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  });
}
