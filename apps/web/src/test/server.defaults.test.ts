import { describe, expect, it } from "vitest";

// The shell asks for availability whenever it draws. If these answers were
// missing, a test that names no handler would send a real request to whatever
// listens on the jsdom address, such as a developer's own API.
const BASE = "http://localhost:3000/api/v1";

describe("the test server's own answers for availability", () => {
  it("answers the person's availability as Available with no times", async () => {
    const answer = await fetch(`${BASE}/availability/mine`);
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({
      data: { value: "AVAILABLE", setAt: null, expiresAt: null },
    });
  });

  it("answers a lookup with one Available entry for each id asked, in order", async () => {
    const answer = await fetch(`${BASE}/availability?ids=b-id,a-id`);
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({
      data: [
        { userId: "b-id", value: "AVAILABLE", setAt: null },
        { userId: "a-id", value: "AVAILABLE", setAt: null },
      ],
    });
  });
});

describe("the test server's own answer for the live updates", () => {
  it("answers a stream that says it is open, and then nothing", async () => {
    const answer = await fetch(`${BASE}/live`);
    expect(answer.status).toBe(200);
    expect(answer.headers.get("Content-Type")).toContain("text/event-stream");
    const reader = answer.body?.getReader();
    const open = await reader?.read();
    expect(new TextDecoder().decode(open?.value)).toBe(": open\n\n");
    const next = await Promise.race([
      reader?.read().then(() => "said something"),
      new Promise((resolve) => setTimeout(resolve, 50, "silence")),
    ]);
    expect(next).toBe("silence");
    // Not awaited: the cancel of a stream that never ends can wait for ever.
    void reader?.cancel();
  });
});

describe("the test server's own answer for Spark's recent conversations", () => {
  it("answers an empty list", async () => {
    const answer = await fetch(`${BASE}/spark/conversations?page=1&pageSize=5`);
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({
      data: [],
      meta: { page: 1, pageSize: 5, total: 0 },
    });
  });
});

describe("the test server's own answer for who gets paid", () => {
  it("answers our own paper, about which nobody has to say anything", async () => {
    const answer = await fetch(`${BASE}/documents/some-id/payee`);
    expect(answer.status).toBe(200);
    expect(await answer.json()).toMatchObject({
      data: { documentId: "some-id", suggested: "OWN", left: false },
    });
  });
});

describe("the test server's own answer for where an order came from", () => {
  it("answers null: the order was typed in", async () => {
    const answer = await fetch(
      `${BASE}/orders/SO-20261224-0001/source-document`,
    );
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({ data: null });
  });
});
