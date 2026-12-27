/**
 * Reads the text of an event stream (the HTML standard, "Server-sent events").
 * It gives the data of each event, and null for a comment: the server writes
 * one now and then so that a reader knows the line is alive. The other fields
 * of the format are not used by our server and are left out.
 *
 * The browser's own EventSource is not used: it cannot tell a refusal from a
 * broken line, so it would try an ended sign-in again and again.
 */
export async function* readEvents(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<string | null, void, undefined> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let unfinished = "";
  let data: string[] = [];
  try {
    for (;;) {
      const { done, value } = await reader.read();
      // An event that was cut off before its blank line is dropped, as the standard says.
      if (done) return;
      const lines = (
        unfinished + decoder.decode(value, { stream: true })
      ).split("\n");
      unfinished = lines.pop() ?? "";
      for (const raw of lines) {
        const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
        if (line === "") {
          if (data.length > 0) yield data.join("\n");
          data = [];
        } else if (line.startsWith(":")) {
          yield null;
        } else if (line.startsWith("data:")) {
          data.push(line.startsWith("data: ") ? line.slice(6) : line.slice(5));
        }
      }
    }
  } finally {
    // Not awaited: a cancel can wait on a stream that never ends.
    reader.cancel().catch(() => undefined);
  }
}
