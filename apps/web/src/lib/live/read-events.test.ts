import { describe, expect, it, vi } from "vitest";
import { readEvents } from "./read-events";

const encoder = new TextEncoder();

function streamOf(...chunks: Uint8Array[]) {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });
}

async function read(...texts: string[]) {
  const events: (string | null)[] = [];
  const body = streamOf(...texts.map((text) => encoder.encode(text)));
  for await (const event of readEvents(body)) events.push(event);
  return events;
}

describe("readEvents", () => {
  it("gives the data of each event, and null for a sign of life", async () => {
    expect(
      await read(
        ": open\n\n",
        "data: one\n\ndata: two\n\n",
        ": still here\n\n",
      ),
    ).toEqual([null, "one", "two", null]);
  });

  it("puts together an event that arrives byte by byte", async () => {
    const bytes = encoder.encode("data: caf\u00e9\n\n");
    const events: (string | null)[] = [];
    const body = streamOf(...[...bytes].map((byte) => Uint8Array.of(byte)));
    for await (const event of readEvents(body)) events.push(event);
    expect(events).toEqual(["caf\u00e9"]);
  });

  it("joins the lines of one event, with or without a space before the text", async () => {
    expect(await read("data: a\ndata:b\ndata:  c\n\n")).toEqual(["a\nb\n c"]);
  });

  it("reads lines that end with a carriage return and a line feed", async () => {
    expect(await read(": open\r\n\r\ndata: a\r\n\r\n")).toEqual([null, "a"]);
  });

  it("leaves out the fields that our server does not use", async () => {
    expect(await read("event: x\nid: 7\nretry: 5\ndata: a\n\n\n")).toEqual([
      "a",
    ]);
  });

  it("drops an event that was cut off before its blank line", async () => {
    expect(await read("data: whole\n\ndata: cut off\n")).toEqual(["whole"]);
  });

  it("lets go of the stream when its reader stops early", async () => {
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode("data: a\n\ndata: b\n\n"));
      },
      cancel,
    });
    for await (const event of readEvents(body)) {
      expect(event).toBe("a");
      break;
    }
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("passes on why the stream broke", async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.error(new TypeError("the line broke"));
      },
    });
    await expect(readEvents(body).next()).rejects.toThrow("the line broke");
  });
});
