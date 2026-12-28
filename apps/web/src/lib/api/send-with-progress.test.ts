import { HttpResponse, http } from "msw";
import { describe, expect, it, vi } from "vitest";
import { held } from "@/test/held";
import { server } from "@/test/server";
import { sendWithProgress } from "./send-with-progress";

const ADDRESS = "http://localhost:3000/api/v1/somewhere";
const nobody = () => undefined;

describe("sending with its progress", () => {
  it("sends the method, the headers and the body, and hands over the answer with its status and headers", async () => {
    let seen: { method: string; type: string | null; body: string } | undefined;
    server.use(
      http.post(ADDRESS, async ({ request }) => {
        seen = {
          method: request.method,
          type: request.headers.get("Content-Type"),
          body: await request.text(),
        };
        return HttpResponse.json(
          { data: "stored" },
          {
            status: 202,
            statusText: "Taken",
            headers: { "X-Request-Id": "trace-1" },
          },
        );
      }),
    );
    const answer = await sendWithProgress(nobody)(ADDRESS, {
      method: "POST",
      headers: { "Content-Type": "application/pdf" },
      body: "%PDF-1.7 the whole file",
    });
    expect(seen).toEqual({
      method: "POST",
      type: "application/pdf",
      body: "%PDF-1.7 the whole file",
    });
    expect(answer.status).toBe(202);
    expect(answer.statusText).toBe("Taken");
    expect(answer.ok).toBe(true);
    expect(answer.headers.get("X-Request-Id")).toBe("trace-1");
    expect(answer.headers.get("Content-Type")).toBe("application/json");
    await expect(answer.json()).resolves.toEqual({ data: "stored" });
  });

  it("says how much has left, up to the whole body", async () => {
    server.use(http.post(ADDRESS, () => HttpResponse.json({})));
    const sent = vi.fn();
    await sendWithProgress(sent)(ADDRESS, { method: "POST", body: "12345678" });
    expect(sent).toHaveBeenLastCalledWith(8);
  });

  it("hands over a refusal like any other answer", async () => {
    server.use(
      http.post(ADDRESS, () => HttpResponse.json({ no: 1 }, { status: 413 })),
    );
    const answer = await sendWithProgress(nobody)(ADDRESS, { method: "POST" });
    expect(answer.ok).toBe(false);
    expect(answer.status).toBe(413);
    await expect(answer.json()).resolves.toEqual({ no: 1 });
  });

  it.each([200, 204, 304])(
    "hands over an answer with no body (%i)",
    async (status) => {
      server.use(http.post(ADDRESS, () => new HttpResponse(null, { status })));
      const answer = await sendWithProgress(nobody)(ADDRESS, {
        method: "POST",
      });
      expect(answer.status).toBe(status);
      await expect(answer.text()).resolves.toBe("");
    },
  );

  it("is an error when no answer came", async () => {
    server.use(http.post(ADDRESS, () => HttpResponse.error()));
    await expect(
      sendWithProgress(nobody)(ADDRESS, { method: "POST" }),
    ).rejects.toThrow(TypeError);
  });

  it("stops on its way when it is told to, and says why", async () => {
    const answer = held();
    const arrived = held();
    server.use(
      http.post(ADDRESS, async () => {
        arrived.release();
        await answer.promise;
        return HttpResponse.json({});
      }),
    );
    const stop = new AbortController();
    const sending = sendWithProgress(nobody)(ADDRESS, {
      method: "POST",
      signal: stop.signal,
    });
    const why = new Error("the person pressed Cancel");
    const outcome = expect(sending).rejects.toBe(why);
    await arrived.promise;
    stop.abort(why);
    await outcome;
    answer.release();
  });

  it("does not start when it was stopped before", async () => {
    const asked = vi.fn();
    server.use(
      http.post(ADDRESS, () => {
        asked();
        return HttpResponse.json({});
      }),
    );
    const why = new Error("too late");
    await expect(
      sendWithProgress(nobody)(ADDRESS, {
        method: "POST",
        signal: AbortSignal.abort(why),
      }),
    ).rejects.toBe(why);
    expect(asked).not.toHaveBeenCalled();
  });
});
