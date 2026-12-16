// The entry of the process that turns an uploaded PNG or JPEG, or one page of a
// scanned PDF, into the picture a vision model is shown (ADR 0085). Like the
// other readers, the API forks it with an empty environment and a low heap
// limit and kills it at a deadline: a picture that declares small and decodes
// large must cost one process, never the API. One message each way: the kind,
// the bytes and the caps in, one result out, as plain data. The parent checks
// the result with a schema.

import { readPageImage } from "./page-image-read.mjs";

const isCount = (value) => Number.isInteger(value) && value > 0;

const PICTURE_CAPS = [
  "maxEdge",
  "maxTokens",
  "longEdge",
  "maxMegapixels",
  "maxBytes",
];
const PDF_LIMITS = [
  "maxPages",
  "maxStreamBytes",
  "maxUnpackedBytes",
  "maxImagePixels",
];

const hasCounts = (record, names) =>
  record !== null &&
  typeof record === "object" &&
  names.every((name) => isCount(record[name]));

function validRequest(message) {
  if (
    message?.type !== "read" ||
    !(message.bytes instanceof Uint8Array) ||
    !hasCounts(message.caps, PICTURE_CAPS)
  ) {
    return false;
  }
  if (message.kind === "png" || message.kind === "jpeg") return true;
  return (
    message.kind === "pdf" &&
    isCount(message.pageNo) &&
    hasCounts(message.limits, PDF_LIMITS)
  );
}

function reply(message) {
  // Leave when the parent has the answer; it kills this process anyway.
  process.send(message, () => process.exit(0));
}

process.once("message", async (message) => {
  if (!validRequest(message)) {
    reply({ type: "result", outcome: "error", code: "bad_request" });
    return;
  }
  try {
    if (message.kind === "pdf") {
      // Loaded here and not at the top: a picture needs no PDF library.
      const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
      const { readPdfPageImage } = await import("./page-image-pdf.mjs");
      reply(
        await readPdfPageImage(
          pdfjs,
          message.bytes,
          message.pageNo,
          message.caps,
          message.limits,
        ),
      );
      return;
    }
    reply(readPageImage(message.kind, message.bytes, message.caps));
  } catch {
    reply({ type: "result", outcome: "error", code: "reader_error" });
  }
});
