import { describe, expect, it } from "vitest";
import { fakePdf, fakePdfjsModule } from "@/test/fakePdfjs";
import { drawPage, openDocument, PDF_OPTIONS } from "./pdfjs";

describe("the options pdf.js is given", () => {
  it("are exactly these, as a whole: a changed or added option shows in this list", () => {
    expect(PDF_OPTIONS).toEqual({
      enableXfa: false,
      useWasm: false,
      disableRange: true,
      disableStream: true,
      disableAutoFetch: true,
      useSystemFonts: true,
      disableFontFace: false,
      stopAtErrors: false,
      maxImageSize: 16_777_216,
      verbosity: 0,
    });
  });

  it("name no file for fonts, character maps or colour profiles, no URL and no eval switch", () => {
    for (const name of [
      "url",
      "wasmUrl",
      "cMapUrl",
      "iccUrl",
      "standardFontDataUrl",
      "isEvalSupported",
    ]) {
      expect(PDF_OPTIONS, name).not.toHaveProperty(name);
    }
  });

  it("serve the worker from this site, and leave the renderer worker off", () => {
    expect(fakePdfjsModule.GlobalWorkerOptions.workerSrc).toBe(
      "/assets/pdf.worker.min-test.js",
    );
    expect(fakePdfjsModule.GlobalWorkerOptions.rendererSrc).toBe("");
  });
});

describe("opening and drawing", () => {
  it("opens a copy of the bytes each time, so the original is never detached", () => {
    const bytes = new TextEncoder().encode("%PDF-1.7 demo").buffer;
    openDocument(bytes);
    openDocument(bytes);
    const copies = fakePdf.getDocument.mock.calls.map(
      ([options]) => (options as { data: Uint8Array }).data,
    );
    expect(copies).toHaveLength(2);
    expect(copies[0]?.buffer).not.toBe(bytes);
    expect(copies[1]?.buffer).not.toBe(copies[0]?.buffer);
    expect(new TextDecoder().decode(copies[1])).toBe("%PDF-1.7 demo");
    expect(bytes.byteLength).toBe(13);
  });

  it("draws with annotations disabled", async () => {
    const task = openDocument(new ArrayBuffer(1));
    const pdf = (await task.promise) as unknown as {
      getPage: (n: number) => Promise<Parameters<typeof drawPage>[0]>;
    };
    const page = await pdf.getPage(1);
    const canvas = document.createElement("canvas");
    drawPage(page, canvas, page.getViewport({ scale: 1 }));
    expect(fakePdf.renders[0]?.annotationMode).toBe(
      fakePdfjsModule.AnnotationMode.DISABLE,
    );
    expect(fakePdf.renders[0]?.canvas).toBe(canvas);
  });
});
