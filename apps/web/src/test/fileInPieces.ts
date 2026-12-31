import { vi } from "vitest";

/**
 * A file that a test sends piece by piece, as a server does that makes it while
 * it sends it. As in a browser, the signal of its request breaks it off.
 */
export function fileInPieces(type = "application/zip") {
  let controller: ReadableStreamDefaultController<Uint8Array> | undefined;
  const cancelled = vi.fn();
  const body = new ReadableStream<Uint8Array>({
    start(made) {
      controller = made;
    },
    cancel: cancelled,
  });
  /** Whether everything that was sent has been read. A break throws away what was not. */
  const taken = () => (controller?.desiredSize ?? 0) > 0;
  const snap = (reason: unknown = new TypeError("the line broke")) => {
    controller?.error(reason);
  };
  return {
    /** The answer to a request, once its headers are there. */
    answer: (init?: Pick<RequestInit, "signal">) => {
      const signal = init?.signal;
      signal?.addEventListener("abort", () => {
        snap(signal.reason);
      });
      return new Response(body, { headers: { "Content-Type": type } });
    },
    send: (bytes: Uint8Array) => {
      controller?.enqueue(bytes);
    },
    /** The server says that this was all, whether it was or not. */
    end: () => {
      controller?.close();
    },
    taken,
    /** The network breaks it. */
    snap,
    /** Called when nobody takes the rest. */
    cancelled,
  };
}
