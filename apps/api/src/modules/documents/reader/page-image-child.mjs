// The entry of the process that turns an uploaded PNG or JPEG into the picture
// a vision model is shown (ADR 0085). Like the other readers, the API forks it
// with an empty environment and a low heap limit and kills it at a deadline: a
// picture that declares small and decodes large must cost one process, never
// the API. One message each way: the kind, the bytes and the caps in, one
// result out, as plain data. The parent checks the result with a schema.

import { readPageImage } from "./page-image-read.mjs";

const isCount = (value) => Number.isInteger(value) && value > 0;

function validRequest(message) {
  const caps = message?.caps;
  return (
    message?.type === "read" &&
    (message.kind === "png" || message.kind === "jpeg") &&
    message.bytes instanceof Uint8Array &&
    caps !== null &&
    typeof caps === "object" &&
    ["maxEdge", "maxTokens", "longEdge", "maxMegapixels", "maxBytes"].every(
      (name) => isCount(caps[name]),
    )
  );
}

function reply(message) {
  // Leave when the parent has the answer; it kills this process anyway.
  process.send(message, () => process.exit(0));
}

process.once("message", (message) => {
  if (!validRequest(message)) {
    reply({ type: "result", outcome: "error", code: "bad_request" });
    return;
  }
  try {
    reply(readPageImage(message.kind, message.bytes, message.caps));
  } catch {
    reply({ type: "result", outcome: "error", code: "reader_error" });
  }
});
