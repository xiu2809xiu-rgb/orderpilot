import { act, render, screen, waitFor } from "@testing-library/react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { COOKIES, HEADERS } from "@orderpilot/shared";
import { useToastStore } from "@/components/common/toast";
import { Toaster } from "@/components/common/Toaster";
import i18n from "@/i18n";
import { apiClient } from "@/lib/api/instance";
import { useSessionStore } from "@/stores/session";
import { fileInPieces } from "@/test/fileInPieces";
import { errorBody, sessionFor } from "@/test/fixtures";
import { must } from "@/test/must";
import { zipOf } from "@/test/zip";
import { makePack, usePackRun } from "./packRun";

const saved = vi.hoisted(
  () => [] as { name: string; content: Blob; type: string }[],
);
const browser = vi.hoisted(() => ({ canSave: true }));
vi.mock("@/components/common/data-table/export/download", () => ({
  downloadFile: (name: string, content: Blob, type: string) => {
    if (!browser.canSave) throw new Error("no room for it");
    saved.push({ name, content, type });
  },
}));

const words = (text: string) => new TextEncoder().encode(text);
const pack = zipOf([
  ["SO-0006/01 Customer PO PO-IN-4807.pdf", words("%PDF-1.7 the PO")],
  ["SO-0006/02 Packing list PL-0006.pdf", words("%PDF-1.7 the list")],
  ["Index.pdf", words("%PDF-1.7 the index")],
]);
const [firstEnd = 0, secondEnd = 0] = pack.ends;
const ORDER = { kind: "order", value: "SO-0006" } as const;

type Asked = [url: string, init: RequestInit];
const fetched = vi.fn<(...asked: Asked) => Promise<Response>>();

beforeAll(async () => {
  await i18n.loadNamespaces(["audit-packs", "components", "common"]);
});
beforeEach(() => {
  saved.length = 0;
  browser.canSave = true;
  fetched.mockReset();
  vi.stubGlobal("fetch", fetched);
  usePackRun.setState({ running: false });
  useSessionStore.setState({
    status: "active",
    session: sessionFor("SUPPORT"),
  });
  render(<Toaster />);
});

const make = (files = 2) =>
  makePack(
    { scope: ORDER, files },
    i18n.getFixedT("en", "audit-packs"),
    i18n.getFixedT("en", "common"),
  );
/** A pack that is under way, and the answer it gets piece by piece. */
function begin(files?: number) {
  const file = fileInPieces();
  fetched.mockImplementation((_url, init) =>
    Promise.resolve(file.answer(init)),
  );
  return { file, ended: make(files) };
}
const messages = () =>
  useToastStore
    .getState()
    .items.map(({ kind, message, description }) => [
      kind,
      message,
      description,
    ]);
const isRunning = () => usePackRun.getState().running;
/** What finds the last request in the server's log. */
const traceId = () =>
  must(new Headers(fetched.mock.lastCall?.[1].headers).get(HEADERS.requestId));

describe("an audit pack on its way", () => {
  it("is none when the app opens", () => {
    expect(usePackRun.getInitialState()).toEqual({ running: false });
  });

  it("is saved whole under the name of what it is about, and the corner says so", async () => {
    const { file, ended } = begin();
    expect(isRunning()).toBe(true);
    file.send(pack.bytes);
    file.end();
    await ended;
    const [url, init] = must(fetched.mock.calls[0]);
    expect(url).toBe("/api/v1/audit-packs");
    expect(init.method).toBe("POST");
    expect(init.body).toBe(JSON.stringify(ORDER));
    expect(saved.map(({ name, type }) => [name, type])).toEqual([
      ["audit-pack-SO-0006.zip", "application/zip"],
    ]);
    const content = new Uint8Array(await must(saved[0]).content.arrayBuffer());
    expect(content).toEqual(pack.bytes);
    expect(messages()).toEqual([
      ["done", "The audit pack was downloaded.", "audit-pack-SO-0006.zip"],
    ]);
    expect(isRunning()).toBe(false);
  });

  it("counts its papers as they come, and not the index", async () => {
    const { file, ended } = begin();
    file.send(pack.bytes.subarray(0, firstEnd));
    expect(await screen.findByText("1 of 2 papers")).toBeVisible();
    const bar = screen.getByRole("progressbar", {
      name: "Making the audit pack",
    });
    expect(bar).toHaveAttribute("aria-valuenow", "50");
    file.send(pack.bytes.subarray(firstEnd, secondEnd));
    expect(await screen.findByText("2 of 2 papers")).toBeVisible();
    // The index is here as well, and not yet the end of it all.
    file.send(pack.bytes.subarray(secondEnd, pack.bytes.length - 1));
    await waitFor(() => {
      expect(file.taken()).toBe(true);
    });
    expect(screen.getByText("2 of 2 papers")).toBeVisible();
    expect(saved).toEqual([]);
    file.send(pack.bytes.subarray(-1));
    file.end();
    await act(() => ended);
    expect(saved).toHaveLength(1);
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("counts nothing when the index is all it holds", async () => {
    const alone = zipOf([["Index.pdf", words("%PDF-1.7")]]).bytes;
    const { file, ended } = begin(0);
    file.send(alone.subarray(0, 20));
    const bar = await screen.findByRole("progressbar", {
      name: "Making the audit pack",
    });
    expect(bar).not.toHaveAttribute("aria-valuetext");
    file.send(alone.subarray(20));
    file.end();
    await act(() => ended);
    expect(saved).toHaveLength(1);
  });

  it("is one at a time", async () => {
    const { file, ended } = begin();
    await make();
    expect(fetched).toHaveBeenCalledTimes(1);
    expect(isRunning()).toBe(true);
    file.send(pack.bytes);
    file.end();
    await ended;
    expect(saved).toHaveLength(1);
  });

  it("ends with the person who asked for it, and leaves nothing to whoever comes next", async () => {
    const { file, ended } = begin();
    file.send(pack.bytes.subarray(0, firstEnd));
    await screen.findByText("1 of 2 papers");
    const { signal } = must(fetched.mock.calls[0])[1];
    expect(signal?.aborted).toBe(false);
    act(() => {
      useSessionStore.setState({
        status: "active",
        session: sessionFor("FINANCE"),
      });
    });
    expect(signal?.aborted).toBe(true);
    await ended;
    expect(saved).toEqual([]);
    expect(messages()).toEqual([]);
    expect(isRunning()).toBe(false);
  });

  it("is not saved for whoever signs in just as its last piece comes", async () => {
    const { file, ended } = begin();
    file.send(pack.bytes);
    await waitFor(() => {
      expect(file.taken()).toBe(true);
    });
    // All of it has been read, so the abort finds nothing left to break.
    file.end();
    act(() => {
      useSessionStore.setState({ status: "anonymous", session: null });
    });
    await ended;
    expect(saved).toEqual([]);
    expect(messages()).toEqual([]);
  });
});

describe("an audit pack that is here once its person has signed out at another tab", () => {
  afterEach(() => {
    document.cookie = `${COOKIES.csrf}=; max-age=0`;
    apiClient.reset();
  });

  it("is not saved, and the tab says that the session has ended", async () => {
    document.cookie = `${COOKIES.csrf}=supports`;
    apiClient.markSessionStarted(sessionFor("SUPPORT").user.id);
    const { file, ended } = begin();
    file.send(pack.bytes);
    await waitFor(() => {
      expect(file.taken()).toBe(true);
    });
    document.cookie = `${COOKIES.csrf}=; max-age=0`;
    fetched.mockResolvedValueOnce(
      Response.json(errorBody("SESSION_EXPIRED"), { status: 401 }),
    );
    file.end();
    await act(() => ended);
    expect(saved).toEqual([]);
    expect(messages()).toEqual([
      [
        "error",
        "The audit pack failed.",
        "Your session has ended. Trace ID: trace-test-1",
      ],
    ]);
    expect(useSessionStore.getState().status).toBe("expired");
    expect(isRunning()).toBe(false);
  });
});

describe("an audit pack that fails", () => {
  const failed = (description: string) => [
    ["error", "The audit pack failed.", description],
  ];

  it.each([
    [
      "the server ends it early and calls it done",
      (file: ReturnType<typeof fileInPieces>) => {
        file.end();
      },
    ],
    [
      "the line breaks",
      (file: ReturnType<typeof fileInPieces>) => {
        file.snap();
      },
    ],
  ])("is never saved in part: %s", async (_name, breakOff) => {
    const { file, ended } = begin();
    file.send(pack.bytes.subarray(0, -1));
    await waitFor(() => {
      expect(file.taken()).toBe(true);
    });
    breakOff(file);
    await ended;
    expect(saved).toEqual([]);
    expect(messages()).toEqual(
      failed(`It did not arrive whole. Try again. Trace ID: ${traceId()}`),
    );
    expect(isRunning()).toBe(false);
  });

  it("does not say that it broke off when it came whole and cannot be saved", async () => {
    browser.canSave = false;
    const { file, ended } = begin();
    file.send(pack.bytes);
    file.end();
    await ended;
    expect(messages()).toEqual(failed("Something went wrong."));
    expect(isRunning()).toBe(false);
  });

  it("says that another one is being made, and nothing of one when too many were asked for", async () => {
    fetched.mockResolvedValueOnce(
      Response.json(errorBody("RATE_LIMITED"), { status: 429 }),
    );
    await make();
    expect(messages()).toEqual(
      failed("Another pack is being made. Try again when it is done."),
    );
    // The limit on requests names the seconds to wait. A pack under way cannot.
    fetched.mockResolvedValueOnce(
      Response.json(errorBody("RATE_LIMITED"), {
        status: 429,
        headers: { "Retry-After": "37" },
      }),
    );
    await make();
    expect(messages()[1]).toEqual(
      failed(
        "Too many attempts. Wait a moment and try again. Trace ID: trace-test-1",
      )[0],
    );
  });

  it("says what any other refusal is, and that the server cannot be reached", async () => {
    fetched.mockResolvedValueOnce(
      Response.json(errorBody("CONFLICT"), { status: 409 }),
    );
    await make();
    fetched.mockRejectedValueOnce(new TypeError("offline"));
    await make();
    expect(messages().map(([, , description]) => description)).toEqual([
      "Someone else changed this first. Reload and try again. Trace ID: trace-test-1",
      `OrderPilot could not reach the server. Check your connection and try again. Trace ID: ${traceId()}`,
    ]);
    expect(saved).toEqual([]);
    expect(isRunning()).toBe(false);
  });
});
