import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { WASM_URL } from "./pdf-open.mjs";

describe("the wasm folder the PDF children hand to pdf.js (ADR 0085)", () => {
  it("is a plain path with a trailing slash, and holds the JBIG2 and JPEG 2000 decoders", () => {
    // pdf.js in Node takes a plain path: a file URL does not work.
    expect(WASM_URL.startsWith("file:")).toBe(false);
    expect(WASM_URL.endsWith("/")).toBe(true);
    expect(WASM_URL).not.toContain("\\");
    // Without these two a scanned page in either format is silently lost.
    expect(existsSync(`${WASM_URL}jbig2.wasm`)).toBe(true);
    expect(existsSync(`${WASM_URL}openjpeg.wasm`)).toBe(true);
  });
});
