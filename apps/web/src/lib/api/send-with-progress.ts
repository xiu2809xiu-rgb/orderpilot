import type { Send } from "./client";

function headersOf(request: XMLHttpRequest): Headers {
  const headers = new Headers();
  for (const line of request.getAllResponseHeaders().split("\r\n")) {
    const colon = line.indexOf(":");
    if (colon > 0) {
      headers.append(line.slice(0, colon), line.slice(colon + 1).trim());
    }
  }
  return headers;
}

/**
 * Sends a request as `fetch` does, and says how many bytes of its body have
 * left. A browser tells that only to the older XMLHttpRequest. The answer is
 * read whole before it is handed over, so this is for one file on its way up
 * and never for an answer that stays open.
 */
export function sendWithProgress(onSent: (bytes: number) => void): Send {
  return async (url, { method = "GET", headers, body, signal }) => {
    signal?.throwIfAborted();
    const request = new XMLHttpRequest();
    const stop = () => {
      request.abort();
    };
    signal?.addEventListener("abort", stop);
    request.open(method, url);
    new Headers(headers).forEach((value, name) => {
      request.setRequestHeader(name, value);
    });
    request.upload.addEventListener("progress", (event) => {
      onSent(event.loaded);
    });
    await new Promise((ended) => {
      request.addEventListener("loadend", ended);
      request.send(body as XMLHttpRequestBodyInit | null | undefined);
    });
    signal?.removeEventListener("abort", stop);
    signal?.throwIfAborted();
    // As with fetch, no answer at all is an error, and any answer is not.
    if (request.status === 0) throw new TypeError("No answer came.");
    // Null for an empty one: a 204 cannot be made with a body, not even with "".
    return new Response(request.responseText || null, {
      status: request.status,
      statusText: request.statusText,
      headers: headersOf(request),
    });
  };
}
