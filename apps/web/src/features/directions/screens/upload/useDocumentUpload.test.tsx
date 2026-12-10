import { act, renderHook } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { describe, expect, it } from "vitest";
import { server } from "@/test/server";
import { pdf } from "./uploadHarness";
import { useDocumentUpload } from "./useDocumentUpload";

const stored = {
  id: "0192b2b0-0000-7000-8000-000000000a03",
  name: "twice.pdf",
  byteSize: 13,
  fingerprint: "eeeeeeeeeeee",
  status: "UPLOADED",
  attested: true,
  createdAt: "2026-12-10T04:00:00.000Z",
  duplicate: false,
};

describe("useDocumentUpload", () => {
  it("sends once when a second call comes before the first is answered", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let calls = 0;
    server.use(
      http.post("*/api/v1/documents", async () => {
        calls += 1;
        await gate;
        return HttpResponse.json({ data: stored }, { status: 202 });
      }),
    );
    const { result } = renderHook(() => useDocumentUpload());
    const file = pdf("twice.pdf");
    let first: unknown;
    let second: unknown;
    await act(async () => {
      const one = result.current.send(file, true);
      const two = result.current.send(file, true);
      second = await two;
      release();
      first = await one;
    });
    expect(second).toBeNull();
    expect(calls).toBe(1);
    expect(first).toMatchObject({ id: stored.id });
    expect(result.current.state.phase).toBe("stored");
  });
});
