import { QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { getDocumentsReadQueryKey } from "@/lib/api/generated/endpoints/documents/documents";
import type * as Sender from "@/lib/api/send-with-progress";
import { createQueryClient } from "@/lib/query";
import { errorBody } from "@/test/fixtures";
import { held } from "@/test/held";
import { must } from "@/test/must";
import { server } from "@/test/server";
import { documentView, pdf } from "./uploadHarness";
import { useDocumentUpload } from "./useDocumentUpload";

// The stand-in server hears the file only as a whole, so a test says itself how
// much of it has left. The rest is the real sender.
const link = vi.hoisted(() => ({
  sent: (bytes: number): void => {
    throw new Error(`nothing was sent yet, not ${String(bytes)} bytes`);
  },
}));
vi.mock("@/lib/api/send-with-progress", async (importOriginal) => {
  const real = await importOriginal<typeof Sender>();
  return {
    sendWithProgress: (onSent: (bytes: number) => void) => {
      link.sent = onSent;
      return real.sendWithProgress(onSent);
    },
  };
});

const stored = {
  ...documentView({ name: "twice.pdf", status: "UPLOADED" }),
  id: "0192b2b0-0000-7000-8000-000000000a03",
  fingerprint: "eeeeeeeeeeee",
  duplicate: false,
};

/** The hook on a page of its own, and a server that answers once the test lets it. */
function setUp() {
  const gate = held();
  const seen = { calls: 0 };
  server.use(
    http.post("*/api/v1/documents", async () => {
      seen.calls += 1;
      await gate.promise;
      return HttpResponse.json({ data: stored }, { status: 202 });
    }),
  );
  const client = createQueryClient();
  const { result } = renderHook(() => useDocumentUpload(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  return { result, client, gate, calls: () => seen.calls };
}

describe("useDocumentUpload", () => {
  it("sends once when a second call comes before the first is answered", async () => {
    const { result, gate, calls } = setUp();
    const file = pdf("twice.pdf");
    let first: unknown;
    let second: unknown;
    await act(async () => {
      const one = result.current.send(file, true);
      const two = result.current.send(file, true);
      second = await two;
      gate.release();
      first = await one;
    });
    expect(second).toBeNull();
    expect(calls()).toBe(1);
    expect(first).toMatchObject({ id: stored.id });
    expect(result.current.state).toMatchObject({
      phase: "stored",
      document: { id: stored.id },
    });
  });

  it("says which file is on its way, how large it is and how much of it has left", async () => {
    const { result, gate } = setUp();
    let sent: Promise<unknown> | undefined;
    act(() => {
      sent = result.current.send(pdf("twice.pdf"), true);
    });
    expect(result.current.state).toEqual({
      phase: "sending",
      name: "twice.pdf",
      size: 13,
      sent: 0,
    });
    act(() => {
      link.sent(5);
    });
    expect(result.current.state).toEqual({
      phase: "sending",
      name: "twice.pdf",
      size: 13,
      sent: 5,
    });
    gate.release();
    await act(async () => {
      await sent;
    });
    // Told too late, it does not bring back a file that is stored.
    act(() => {
      link.sent(13);
    });
    expect(result.current.state.phase).toBe("stored");
  });

  it("has a minute for a large file over a slow line, not the usual fifteen seconds", async () => {
    const { result, gate } = setUp();
    const limit = vi.spyOn(AbortSignal, "timeout");
    gate.release();
    await act(async () => {
      await result.current.send(pdf("twice.pdf"), true);
    });
    expect(limit.mock.calls).toEqual([[60_000]]);
    limit.mockRestore();
  });

  it.each([
    ["the API refuses it", 413, "VALIDATION_FAILED", "refused"],
    ["the API is at fault", 500, "INTERNAL_ERROR", "failed"],
    ["something on the way to the API refuses it", 413, null, "failed"],
  ] as const)(
    "can be tried again unless the API itself refused the file: %s",
    async (_, status, code, phase) => {
      const { result } = setUp();
      server.use(
        http.post("*/api/v1/documents", () =>
          code
            ? HttpResponse.json(errorBody(code), { status })
            : new HttpResponse("<h1>Too large</h1>", {
                status,
                headers: { "Content-Type": "text/html" },
              }),
        ),
      );
      await act(async () => {
        expect(await result.current.send(pdf("twice.pdf"), true)).toBeNull();
      });
      expect(result.current.state.phase).toBe(phase);
    },
  );

  it("keeps the answer for the page that follows the document, and marks it as old, so the page asks at once", async () => {
    const { result, client, gate } = setUp();
    gate.release();
    await act(async () => {
      await result.current.send(pdf("twice.pdf"), true);
    });
    const key = getDocumentsReadQueryKey(stored.id);
    expect(client.getQueryData(key)).toMatchObject({
      data: { id: stored.id, name: "twice.pdf", status: "UPLOADED" },
    });
    expect(must(client.getQueryState(key)).dataUpdatedAt).toBe(0);
  });

  it("is at rest again after a cancel, and takes the next file", async () => {
    const { result, gate, calls } = setUp();
    let sent: Promise<unknown> | undefined;
    act(() => {
      sent = result.current.send(pdf("twice.pdf"), true);
    });
    // While it is on its way, forgetting the last one changes nothing.
    act(() => {
      result.current.reset();
    });
    expect(result.current.state.phase).toBe("sending");
    await waitFor(() => {
      expect(calls()).toBe(1);
    });
    await act(async () => {
      result.current.cancel();
      expect(await sent).toBeNull();
    });
    expect(result.current.state).toEqual({ phase: "idle" });
    gate.release();
    await act(async () => {
      expect(await result.current.send(pdf("twice.pdf"), true)).toMatchObject({
        id: stored.id,
      });
    });
    expect(calls()).toBe(2);
    act(() => {
      result.current.reset();
    });
    expect(result.current.state).toEqual({ phase: "idle" });
  });

  it("does not stop a file that has left whole: the server stores it, so the page must not say that it did not", async () => {
    const { result, gate } = setUp();
    let sent: Promise<unknown> | undefined;
    act(() => {
      sent = result.current.send(pdf("twice.pdf"), true);
    });
    act(() => {
      link.sent(13);
      result.current.cancel();
    });
    expect(result.current.state.phase).toBe("sending");
    gate.release();
    await act(async () => {
      expect(await sent).toMatchObject({ id: stored.id });
    });
    expect(result.current.state.phase).toBe("stored");
  });

  it("stops one of which a last byte is still here", async () => {
    const { result } = setUp();
    let sent: Promise<unknown> | undefined;
    act(() => {
      sent = result.current.send(pdf("twice.pdf"), true);
    });
    await act(async () => {
      link.sent(12);
      result.current.cancel();
      expect(await sent).toBeNull();
    });
    expect(result.current.state).toEqual({ phase: "idle" });
  });
});
