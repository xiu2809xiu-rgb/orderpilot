import { PassThrough, Writable } from "node:stream";
import { Logger } from "@nestjs/common";
import { createSyntheticDataset } from "@orderpilot/synthetic-data";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Clock } from "../../common/clock.js";
import { ConflictError } from "../../common/domain-error.js";
import type { AppConfig } from "../../config/app-config.js";
import { captureServerError } from "../../telemetry/sentry.js";
import type { PackDocument } from "../documents/document-pack.service.js";
import type { OrderRecordReader } from "../workflows/order-record-reader.js";
import type { AuditPackAuditor } from "./audit-pack.auditor.js";
import { AuditPacksService } from "./audit-packs.service.js";
import {
  REQUEST,
  actor,
  plannerOf,
  recordsOf,
  type PlannerOptions,
} from "./testing/pack-kit.contract.js";
import { filesIn, linesOn } from "./testing/pack-reading.contract.js";

vi.mock("../../telemetry/sentry.js", () => ({ captureServerError: vi.fn() }));

/** What the service logs as a warning and as an error, kept out of the test's output. */
function logged() {
  const warned = vi
    .spyOn(Logger.prototype, "warn")
    .mockImplementation(() => undefined);
  const failed = vi
    .spyOn(Logger.prototype, "error")
    .mockImplementation(() => undefined);
  return { warned, failed, reported: vi.mocked(captureServerError) };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.mocked(captureServerError).mockClear();
});

const dataset = createSyntheticDataset();
const ORDER = { kind: "order", value: "SO-0001" } as const;
const VENDOR = { kind: "vendor", value: "V-0003" } as const;

function stored(id: string): PackDocument {
  return {
    id,
    orderNo: null,
    cameIn: new Date("2026-11-02T03:00:00Z"),
    type: "OTHER",
    number: id,
    checked: null,
    file: { kind: "pdf", byteSize: 9, objectKey: `${id}.pdf`, sha256: "x" },
  };
}

class FixedClock extends Clock {
  now(): Date {
    return new Date("2026-11-02T08:20:00Z");
  }
}

function serviceOf(
  options: PlannerOptions = {},
  of: (orderNo: string) => Promise<unknown> = recordsOf(dataset),
  dataOrigin: AppConfig["dataOrigin"] = "synthetic",
) {
  const built = vi.fn<AuditPackAuditor["built"]>(() => Promise.resolve());
  const brokenOff = vi.fn(() => Promise.resolve());
  const service = new AuditPacksService(
    plannerOf({ dataset, ...options }),
    { built, brokenOff } as unknown as AuditPackAuditor,
    { of } as unknown as OrderRecordReader,
    new FixedClock(),
    { auditPacks: { papers: [] }, dataOrigin } as unknown as AppConfig,
  );
  return { service, built, brokenOff };
}

/** Takes everything, and says what came. */
function taker() {
  const pieces: Buffer[] = [];
  const names: string[] = [];
  const stream = new Writable({
    write(piece: Buffer, _encoding, done) {
      pieces.push(piece);
      done();
    },
  });
  return {
    names,
    whole: () => Buffer.concat(pieces),
    open: (fileName: string) => {
      names.push(fileName);
      return stream;
    },
  };
}

describe("a pack that is sent", () => {
  it("is saved under its scope, opens, and is on record once", async () => {
    const { service, built, brokenOff } = serviceOf();
    const { names, whole, open } = taker();
    await service.send(actor(), ORDER, REQUEST, open);
    expect(names).toEqual(["audit-pack-SO-0001.zip"]);
    expect([...filesIn(whole()).keys()][0]).toBe("Index.pdf");
    expect(built).toHaveBeenCalledTimes(1);
    expect(built).toHaveBeenCalledWith(
      actor(),
      ORDER,
      expect.objectContaining({ orders: 1, bytes: whole().byteLength }),
      REQUEST,
    );
    expect(brokenOff).not.toHaveBeenCalled();
  });

  it("counts the search for its papers as work on it", async () => {
    const { service, built } = serviceOf({
      documents: {
        ofOrders: () =>
          new Promise((resolve) => {
            setTimeout(() => {
              resolve([]);
            }, 400);
          }),
      },
    });
    await service.send(actor(), ORDER, REQUEST, taker().open);
    const [, , pack] = built.mock.calls[0] ?? [];
    // A timer may end a little early.
    expect(pack?.buildMs).toBeGreaterThan(390);
  });

  it("holds what the question before it said", async () => {
    const { service } = serviceOf();
    const contents = await service.contents(actor(), ORDER, REQUEST);
    const { whole, open } = taker();
    await service.send(actor(), ORDER, REQUEST, open);
    expect(contents).toMatchObject({ state: "ready", orders: 1 });
    expect(filesIn(whole()).size).toBe(contents.files + 1);
  });

  it.each([
    ["is made up, on every page", "synthetic", "Synthetic demo data. "],
    ["is real, by saying nothing", "real", ""],
  ] as const)(
    "says who made it and when, and that its data %s",
    async (_name, origin, begins) => {
      const { service } = serviceOf({}, undefined, origin);
      const { whole, open } = taker();
      await service.send(actor(), ORDER, REQUEST, open);
      const index = filesIn(whole()).get("Index.pdf");
      if (index === undefined) throw new Error("It has an index");
      const pages = await linesOn(index);
      expect(pages[0]?.[2]).toBe(
        "Made by Mei Tan, Support, on 2 Nov 2026, 16:20 Singapore time.",
      );
      for (const lines of pages) {
        expect(lines.at(-1)).toMatch(/Audit pack: Order SO-0001 \| Page \d/);
        expect(lines.at(-1)?.startsWith(`${begins}Audit pack`)).toBe(true);
      }
    },
  );

  it("has no history for an order that no workflow runs, and fails for any other reason", async () => {
    const none = serviceOf({}, () => Promise.resolve(null));
    await none.service.send(actor(), ORDER, REQUEST, taker().open);
    expect(none.built).toHaveBeenCalledTimes(1);

    const { failed } = logged();
    const down = serviceOf({}, () => Promise.reject(new Error("No database")));
    await down.service.send(actor(), ORDER, REQUEST, taker().open);
    expect(down.built).not.toHaveBeenCalled();
    expect(down.brokenOff).toHaveBeenCalledTimes(1);
    expect(failed).toHaveBeenCalledTimes(1);
  });
});

describe("a pack that cannot be made", () => {
  it("is refused before anything is opened when there is nothing in it", async () => {
    const { service, built, brokenOff } = serviceOf();
    const { names, open } = taker();
    const refused = service.send(actor(), VENDOR, REQUEST, open);
    await expect(refused).rejects.toBeInstanceOf(ConflictError);
    await expect(refused).rejects.toMatchObject({
      details: [{ path: "value", message: "empty" }],
    });
    expect(names).toEqual([]);
    expect(built).not.toHaveBeenCalled();
    expect(brokenOff).not.toHaveBeenCalled();
    expect(await service.contents(actor(), VENDOR, REQUEST)).toMatchObject({
      state: "empty",
    });
  });

  it("is refused before anything is opened when the first file cannot be reached", async () => {
    const { service, brokenOff } = serviceOf({
      documents: {
        loose: () => Promise.resolve([stored("a")]),
        read: () => Promise.reject(new Error("The store is down")),
      },
    });
    const { names, open } = taker();
    await expect(service.send(actor(), VENDOR, REQUEST, open)).rejects.toThrow(
      "The store is down",
    );
    expect(names).toEqual([]);
    expect(brokenOff).not.toHaveBeenCalled();
  });

  it("breaks off when a later file cannot be reached, and nobody is told that it is whole", async () => {
    const { warned, failed, reported } = logged();
    const { service, built, brokenOff } = serviceOf({
      documents: {
        loose: () => Promise.resolve([stored("a"), stored("b")]),
        read: ({ id }) =>
          id === "a"
            ? Promise.resolve(new Uint8Array(9))
            : Promise.reject(new Error("The store is down")),
      },
    });
    const response = new PassThrough();
    response.resume();
    const closed = new Promise((resolve) => response.once("close", resolve));
    await service.send(actor(), VENDOR, REQUEST, () => response);
    await closed;
    // Cut, not ended: a browser shows a download that failed.
    expect(response.destroyed).toBe(true);
    expect(response.writableFinished).toBe(false);
    expect(built).not.toHaveBeenCalled();
    expect(brokenOff).toHaveBeenCalledTimes(1);
    // Nobody can be answered any more, so it is reported here, with its cause.
    const cause: unknown = expect.objectContaining({
      message: "The store is down",
    });
    expect(failed).toHaveBeenCalledWith(
      { traceId: REQUEST.traceId, err: cause },
      "An audit pack broke off",
    );
    expect(reported).toHaveBeenCalledWith(cause, REQUEST.traceId);
    expect(warned).not.toHaveBeenCalled();
  });

  it("is reported with its own cause when the trail cannot be written either", async () => {
    const { failed, reported } = logged();
    const { service, brokenOff } = serviceOf({
      documents: {
        loose: () => Promise.resolve([stored("a"), stored("b")]),
        read: ({ id }) =>
          id === "a"
            ? Promise.resolve(new Uint8Array(9))
            : Promise.reject(new Error("The store is down")),
      },
    });
    brokenOff.mockRejectedValueOnce(new Error("No database"));
    await service.send(actor(), VENDOR, REQUEST, taker().open);
    const cause: unknown = expect.objectContaining({
      message: "The store is down",
    });
    const { traceId } = REQUEST;
    expect(failed.mock.calls).toEqual([
      [
        { traceId, errorName: "Error" },
        "The audit row of a broken off audit pack was not written",
      ],
      [{ traceId, err: cause }, "An audit pack broke off"],
    ]);
    expect(reported.mock.calls).toEqual([[cause, traceId]]);
  });
});

describe("a person who goes away", () => {
  it("ends the work, and the trail says what had left, and nothing is reported as a fault", async () => {
    const { warned, failed, reported } = logged();
    const read = vi.fn(() => Promise.resolve(new Uint8Array(9)));
    const papers = Array.from({ length: 50 }, (_, index) =>
      stored(String(index)),
    );
    const { service, built, brokenOff } = serviceOf({
      documents: { loose: () => Promise.resolve(papers), read },
    });
    let taken = 0;
    const leaves: Writable = new Writable({
      highWaterMark: 1,
      write(_piece, _encoding, done) {
        taken += 1;
        if (taken === 4) leaves.destroy();
        done();
      },
    });
    await service.send(actor(), VENDOR, REQUEST, () => leaves);
    expect(built).not.toHaveBeenCalled();
    expect(brokenOff).toHaveBeenCalledTimes(1);
    // Not all fifty were read for nobody.
    expect(read.mock.calls.length).toBeLessThan(30);
    expect(warned).toHaveBeenCalledTimes(1);
    expect(failed).not.toHaveBeenCalled();
    expect(reported).not.toHaveBeenCalled();
  });

  const one = {
    documents: {
      loose: () => Promise.resolve([stored("a")]),
      read: () => Promise.resolve(new Uint8Array(9)),
    },
  };

  it("leaves no row when they had gone before the first piece could be sent", async () => {
    const { warned, failed } = logged();
    const { service, built, brokenOff } = serviceOf(one);
    const gone = new PassThrough();
    gone.destroy();
    await service.send(actor(), VENDOR, REQUEST, () => gone);
    expect(built).not.toHaveBeenCalled();
    expect(brokenOff).not.toHaveBeenCalled();
    expect(warned.mock.calls).toEqual([
      [
        { traceId: REQUEST.traceId, errorName: "TakerGone" },
        "An audit pack was not taken to its end",
      ],
    ]);
    expect(failed).not.toHaveBeenCalled();
  });

  it("is anybody who takes longer than ten minutes, and the place is free again", async () => {
    const { warned, failed } = logged();
    const limit = new AbortController();
    const timeout = vi
      .spyOn(AbortSignal, "timeout")
      .mockReturnValue(limit.signal);
    const { service, built, brokenOff } = serviceOf(one);
    let begin: () => void = () => undefined;
    const begun = new Promise<void>((resolve) => {
      begin = resolve;
    });
    // Takes one piece and never says that it is ready for the next.
    const stuck = new Writable({
      highWaterMark: 1,
      write() {
        begin();
      },
    });
    const sent = service.send(actor(), VENDOR, REQUEST, () => stuck);
    await begun;
    await expect(
      service.send(actor(), VENDOR, REQUEST, taker().open),
    ).rejects.toMatchObject({ code: "RATE_LIMITED" });
    limit.abort();
    await sent;
    expect(timeout).toHaveBeenCalledWith(600_000);
    expect(stuck.destroyed).toBe(true);
    expect(built).not.toHaveBeenCalled();
    expect(brokenOff).toHaveBeenCalledTimes(1);
    expect(warned).toHaveBeenCalledTimes(1);
    expect(failed).not.toHaveBeenCalled();
    timeout.mockRestore();
    await service.send(actor(), VENDOR, REQUEST, taker().open);
    expect(built).toHaveBeenCalledTimes(1);
  });
});

describe("more than one pack at once", () => {
  it("is one for each sign-in and two in all, and a place is free again after it", async () => {
    let go: () => void = () => undefined;
    const wait = new Promise<void>((resolve) => {
      go = resolve;
    });
    const { service } = serviceOf({
      documents: {
        loose: () => Promise.resolve([stored("a")]),
        read: () => wait.then(() => new Uint8Array(9)),
      },
    });
    const as = (sessionId: string) => ({ ...actor(), sessionId });
    const send = (sessionId: string) =>
      service.send(as(sessionId), VENDOR, REQUEST, taker().open);
    const busy = { code: "RATE_LIMITED" };

    const first = send("one");
    await expect(send("one")).rejects.toMatchObject(busy);
    const second = send("two");
    await expect(send("three")).rejects.toMatchObject(busy);
    go();
    await Promise.all([first, second]);
    await expect(send("one")).resolves.toBeUndefined();
    await expect(send("three")).resolves.toBeUndefined();
  });

  it("gives the place back when a pack is refused", async () => {
    const { service } = serviceOf();
    for (let attempt = 0; attempt < 4; attempt += 1) {
      await expect(
        service.send(actor(), VENDOR, REQUEST, taker().open),
      ).rejects.toBeInstanceOf(ConflictError);
    }
  });
});
