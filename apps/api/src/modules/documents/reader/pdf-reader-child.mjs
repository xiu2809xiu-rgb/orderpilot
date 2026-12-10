// The entry of the process that reads a PDF. The API forks it with a low heap
// limit and kills it at a deadline, because a few kilobytes of compressed data
// can ask for gigabytes and a worker thread's limit would not bound that.
//
// It imports only pdfjs-dist and Node's own modules, so the same file runs from
// the source tree (the tests) and from dist (the image, where the build copies
// it). It speaks one message each way: the bytes and the caps in, one result
// out, as plain data. The parent checks the result with a schema and kills the
// process on anything else.

import { pdfjsFindings } from "./pdf-active-content.mjs";
import { ReadRefusal, readPageText } from "./pdf-page-text.mjs";
import { scanStructure } from "./pdf-structure.mjs";

const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");

const isCount = (value) => Number.isInteger(value) && value > 0;

/** The message is ours, but a child that trusts nothing is easier to reason about. */
function validRequest(message) {
  const caps = message?.caps;
  return (
    message?.type === "read" &&
    message.bytes instanceof Uint8Array &&
    caps !== null &&
    typeof caps === "object" &&
    [
      "maxPages",
      "maxChars",
      "maxItemsPerPage",
      "maxStreamBytes",
      "maxUnpackedBytes",
    ].every((name) => isCount(caps[name]))
  );
}

const refused = (code, findings = []) => ({
  type: "result",
  outcome: "refused",
  code,
  findings,
});

async function read(bytes, caps) {
  const scan = scanStructure(
    Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    caps,
  );
  if (scan.unpackedTooLarge)
    return refused("too_large_unpacked", scan.findings);
  // An object stream the scan could not open may hold an action it did not see.
  if (scan.unscanned) return refused("active_content", scan.findings);

  // A plain copy: pdf.js takes ownership of the array it is given.
  const task = pdfjs.getDocument({
    data: new Uint8Array(bytes),
    isEvalSupported: false,
    disableFontFace: true,
    useSystemFonts: false,
    verbosity: 0,
  });
  try {
    let pdf;
    try {
      pdf = await task.promise;
    } catch (error) {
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
    if (pdf.numPages > caps.maxPages) {
      return refused("too_many_pages", scan.findings);
    }
    const found = new Set(scan.findings);
    for (const finding of await pdfjsFindings(pdf, pdf.numPages))
      found.add(finding);
    if (found.size > 0) return refused(codeOf([...found]), [...found]);

    const used = { chars: 0 };
    const pages = [];
    for (let pageNo = 1; pageNo <= pdf.numPages; pageNo += 1) {
      pages.push(await readPageText(pdf, pageNo, caps, used, pdfjs.OPS));
    }
    return { type: "result", outcome: "read", pages };
  } finally {
    await task.destroy();
  }
}

const codeOf = (findings) =>
  findings.includes("encrypted") ? "encrypted" : "active_content";

function reply(message) {
  // Leave when the parent has the answer; it kills this process anyway.
  process.send(message, () => process.exit(0));
}

process.once("message", (message) => {
  if (!validRequest(message)) {
    reply({ type: "result", outcome: "error", code: "bad_request" });
    return;
  }
  read(message.bytes, message.caps).then(
    (result) => {
      reply(result);
    },
    (error) => {
      if (error instanceof ReadRefusal) {
        reply(refused(error.code));
        return;
      }
      reply({ type: "result", outcome: "error", code: "reader_error" });
    },
  );
});
