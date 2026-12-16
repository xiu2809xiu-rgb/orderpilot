// How a PDF is opened by either child that parses one (the text reader and the
// page-image child, ADR 0076 and ADR 0085): the structure and active-content
// checks first, then pdf.js, with the options both must share. One place, so
// that the picture child can never open a file the reader would have refused.
//
// Plain JavaScript that imports only Node's own modules and the two scans, so
// that it runs the same from the source tree (the tests) and from dist.

import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pdfjsFindings } from "./pdf-active-content.mjs";
import { scanStructure } from "./pdf-structure.mjs";

const require = createRequire(import.meta.url);

/**
 * The folder of pdf.js's WebAssembly decoders (JBIG2, JPEG 2000 and colour
 * profiles). pdf.js reads it once per process, from the first document opened,
 * and in Node it needs a plain path that ends in a slash: a file URL does not
 * work. Without it a JBIG2 or JPEG 2000 image is silently lost.
 */
export const WASM_URL = `${join(dirname(require.resolve("pdfjs-dist/package.json")), "wasm").replaceAll("\\", "/")}/`;

const refused = (code, findings = []) => ({
  refused: { code, findings },
});

const codeOf = (findings) =>
  findings.includes("encrypted") ? "encrypted" : "active_content";

/**
 * Checks and opens a PDF. Gives `{ refused: { code, findings } }` for a file
 * that is not to be read, or `{ pdf, close }` where `close` must be awaited
 * when the caller is done. Throws what pdf.js throws for anything else.
 *
 * @param {typeof import("pdfjs-dist")} pdfjs
 * @param {Uint8Array} bytes
 * @param {{ maxPages: number, maxStreamBytes: number, maxUnpackedBytes: number, maxImagePixels: number }} limits
 */
export async function openCheckedPdf(
  pdfjs,
  bytes,
  limits,
  { drawing = false } = {},
) {
  // Only the child that draws decodes pixels, so only it checks image sizes:
  // the text reader never decodes an image, and must keep reading the text of
  // a PDF whose scan is large.
  const scan = scanStructure(
    Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    drawing ? limits : { ...limits, maxImagePixels: undefined },
  );
  if (scan.unpackedTooLarge)
    return refused("too_large_unpacked", scan.findings);
  // An object stream the scan could not open may hold an action it did not see.
  if (scan.unscanned) return refused("active_content", scan.findings);
  if (scan.imageTooLarge) return refused("image_too_large", scan.findings);

  // A plain copy: pdf.js takes ownership of the array it is given.
  const task = pdfjs.getDocument({
    data: new Uint8Array(bytes),
    disableFontFace: true,
    useSystemFonts: false,
    // Warnings on, so that a dropped image can be told from a blank page
    // (watchImages); the children's output goes nowhere.
    verbosity: 1,
    wasmUrl: WASM_URL,
    // pdf.js checks the size an image dictionary declares and leaves a larger
    // one out of the page. It does not read a JPEG's own header or a soft
    // mask's size, which the structure scan checks before pdf.js opens the file.
    maxImageSize: limits.maxImagePixels,
  });
  const close = () => task.destroy();
  try {
    let pdf;
    try {
      pdf = await task.promise;
    } catch (error) {
      await close();
      if (error?.name === "PasswordException") {
        return refused("encrypted", [...scan.findings, "encrypted"]);
      }
      if (scan.findings.length > 0)
        return refused(codeOf(scan.findings), scan.findings);
      if (
        ["InvalidPDFException", "FormatError", "XRefParseException"].includes(
          error?.name,
        )
      ) {
        return refused("unreadable");
      }
      throw error;
    }
    if (pdf.numPages > limits.maxPages) {
      await close();
      return refused("too_many_pages", scan.findings);
    }
    const found = new Set(scan.findings);
    for (const finding of await pdfjsFindings(pdf, pdf.numPages))
      found.add(finding);
    if (found.size > 0) {
      await close();
      return refused(codeOf([...found]), [...found]);
    }
    return { pdf, close };
  } catch (error) {
    await close();
    throw error;
  }
}
