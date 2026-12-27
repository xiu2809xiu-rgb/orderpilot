import { vi } from "vitest";

const encoder = new TextEncoder();

/**
 * A stream of live updates that a test writes to, as the server would. It says
 * at once that it is open, as the server does, unless its `first` word is null.
 */
export function openLine(first: string | null = ": open\n\n") {
  let controller: ReadableStreamDefaultController<Uint8Array> | undefined;
  const cancelled = vi.fn();
  const body = new ReadableStream<Uint8Array>({
    start(made) {
      controller = made;
      if (first !== null) made.enqueue(encoder.encode(first));
    },
    cancel: cancelled,
  });
  const say = (text: string) => {
    controller?.enqueue(encoder.encode(text));
  };
  return {
    body,
    cancelled,
    say,
    /** Says that these lists have changed. */
    tell: (...lists: string[]) => {
      say(`data: ${JSON.stringify({ lists })}\n\n`);
    },
    /** The server ends it. */
    end: () => {
      controller?.close();
    },
    /** The network breaks it, or an abort does. */
    snap: (reason: unknown = new TypeError("the line broke")) => {
      controller?.error(reason);
    },
  };
}

export type Line = ReturnType<typeof openLine>;

/** The answer of the stream's route: open, and with no news until the test has some. */
export function lineAnswer(line: Pick<Line, "body"> = openLine()): Response {
  return new Response(line.body, {
    headers: { "Content-Type": "text/event-stream; charset=utf-8" },
  });
}
