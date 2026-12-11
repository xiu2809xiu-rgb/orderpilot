import { useEffect, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import { PdfFailure, type PdfFailureKind } from "./pdfFailure";
import { pdfjsModule, type PdfJs } from "./pdfjsModule";

export type PdfDocumentState =
  | { readonly status: "idle" }
  | { readonly status: "loading" }
  | {
      readonly status: "ready";
      readonly pdf: PDFDocumentProxy;
      readonly lib: PdfJs;
    }
  | { readonly status: "failed"; readonly error: unknown };

/** What the effect last settled, and for which bytes: a state for other bytes is never shown. */
interface Settled {
  readonly forBytes: ArrayBuffer;
  readonly state: PdfDocumentState;
}

/**
 * Opens the downloaded bytes with pdf.js, loading the library first. Nothing
 * is loaded while there are no bytes, so a file that was refused never fetches
 * pdf.js. The loading task is destroyed when the bytes change and when the
 * view goes, so no document or worker is left behind. `retry` opens the kept
 * bytes again, and fetches the library again if its chunk had failed.
 */
export function usePdfDocument(bytes: ArrayBuffer | undefined) {
  const [settled, setSettled] = useState<Settled | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (bytes === undefined) {
      setSettled(null);
      return;
    }
    const stop = new AbortController();
    const gone = () => stop.signal.aborted;
    let task: ReturnType<PdfJs["openDocument"]> | undefined;
    setSettled({ forBytes: bytes, state: { status: "loading" } });
    void (async () => {
      let stage: PdfFailureKind = "viewer";
      try {
        const lib = await pdfjsModule.load();
        if (gone()) return;
        stage = "open";
        task = lib.openDocument(bytes);
        const pdf = await task.promise;
        if (!gone()) {
          setSettled({ forBytes: bytes, state: { status: "ready", pdf, lib } });
        }
      } catch (error) {
        if (!gone()) {
          setSettled({
            forBytes: bytes,
            state: { status: "failed", error: new PdfFailure(stage, error) },
          });
        }
      }
    })();
    return () => {
      stop.abort();
      // Frees the worker's copy of the document and ends a load still running.
      void task?.destroy();
    };
  }, [bytes, attempt]);

  // Read at render, so the commit after the bytes went never holds the old document.
  const state: PdfDocumentState =
    bytes === undefined
      ? { status: "idle" }
      : settled?.forBytes === bytes
        ? settled.state
        : { status: "loading" };

  return {
    state,
    retry: () => {
      setAttempt((count) => count + 1);
    },
  };
}
