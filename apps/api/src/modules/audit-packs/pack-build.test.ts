import { createHash } from "node:crypto";
import { createSyntheticDataset } from "@orderpilot/synthetic-data";
import { describe, expect, it, vi } from "vitest";
import type { FinishedPack, PackFigures } from "./audit-pack.auditor.js";
import type { PackFile, PackPaper, PackPlan } from "./domain/pack-types.js";
import { PackBuild, type PackBuildParts } from "./pack-build.js";
import { actor, plannerOf, recordsOf } from "./testing/pack-kit.contract.js";
import { filesIn, linesOn } from "./testing/pack-reading.contract.js";

const dataset = createSyntheticDataset();
const madeAt = new Date("2026-11-02T08:20:00Z");

const words = (text: string) => new TextEncoder().encode(text);
const fileOf = (
  read: PackFile["read"],
  extension = "pdf",
): PackPaper["file"] => ({ extension, byteSize: 1, read });

function paper(more: Partial<PackPaper>): PackPaper {
  return {
    type: "OTHER",
    number: null,
    orderNo: null,
    cameIn: new Date("2026-11-01T02:00:00Z"),
    due: null,
    checked: null,
    file: fileOf(() => Promise.resolve(words("a file"))),
    ...more,
  };
}
const planOf = (loose: readonly PackPaper[]): PackPlan => ({
  scope: { kind: "vendor", value: "V-0003" },
  title: "Quenby Origin Works (V-0003)",
  orders: [],
  loose,
});

function buildOf(plan: PackPlan, more: Partial<PackBuildParts> = {}) {
  const finished = vi.fn<(pack: FinishedPack) => Promise<void>>(() =>
    Promise.resolve(),
  );
  const brokenOff = vi.fn<(pack: PackFigures) => Promise<void>>(() =>
    Promise.resolve(),
  );
  const build = new PackBuild({
    plan,
    startedAt: performance.now(),
    index: {
      madeBy: "Mei Tan, Support",
      madeAt,
      wanted: [["PAYMENT_ADVICE"]],
      synthetic: true,
    },
    recordOf: recordsOf(dataset),
    finished,
    brokenOff,
    ...more,
  });
  return { build, finished, brokenOff };
}

async function taken(build: PackBuild): Promise<Buffer> {
  const pieces: Uint8Array[] = [];
  for await (const piece of build.pieces()) pieces.push(piece);
  return Buffer.concat(pieces);
}

const planOfOrder = (value: string) =>
  plannerOf({ dataset }).plan(actor(), { kind: "order", value }, "trace");

/** The index of a pack that was taken whole, line by line. */
const indexIn = async (files: ReadonlyMap<string, Uint8Array>) =>
  (await linesOn(files.get("Index.pdf") ?? words(""))).flat();
const indexOfOrder = async (
  orderNo: string,
  more: Partial<PackBuildParts> = {},
) => {
  const { build } = buildOf(await planOfOrder(orderNo), more);
  return indexIn(filesIn(await taken(build)));
};

/** An order whose invoice is on record, and of whose payment the bank's advice is not. */
function invoiced({ paid }: { paid: boolean }): string {
  const confirmed = new Set(
    dataset.payments.flatMap(({ confirmedAt, orderNo }) =>
      confirmedAt === null ? [] : [orderNo],
    ),
  );
  const order = dataset.orders.find(({ header, documents }) => {
    const came = documents.flatMap(({ type, receivedAt }) =>
      receivedAt === null ? [] : [type],
    );
    return (
      confirmed.has(header.no) === paid &&
      came.includes("SALES_INVOICE") &&
      !came.includes("PAYMENT_ADVICE")
    );
  });
  if (!order) throw new Error("The set has one");
  return order.header.no;
}

describe("a pack of an order", () => {
  it("is one archive: the index first, and each paper in the order's folder", async () => {
    const orderNo = invoiced({ paid: true });
    const plan = await planOfOrder(orderNo);
    const { build, finished, brokenOff } = buildOf(plan);
    const archive = await taken(build);
    const files = filesIn(archive);

    const kept = plan.orders[0]?.papers.filter(
      ({ file }) => file !== null && "read" in file,
    );
    const names = [...files.keys()];
    expect(names).toHaveLength((kept?.length ?? 0) + 1);
    expect(names[0]).toBe("Index.pdf");
    expect(names[1]?.startsWith(`${orderNo}/01 Customer PO PO-`)).toBe(true);

    const index = await indexIn(files);
    expect(index).toContain(
      "Made by Mei Tan, Support, on 2 Nov 2026, 16:20 Singapore time.",
    );
    expect(index.join("\n")).toContain("01 Customer PO PO-");
    // Finance has confirmed the payment, so nobody asks for the advice.
    expect(index.join("\n")).not.toContain("Nothing here for");
    expect(index.join("\n")).toMatch(/confirmed: USD [\d,.]+, paid on /);

    expect(brokenOff).not.toHaveBeenCalled();
    expect(finished).toHaveBeenCalledTimes(1);
    const [figures] = finished.mock.calls[0] ?? [];
    expect(figures).toMatchObject({
      orders: 1,
      files: names.length - 1,
      bytes: archive.byteLength,
      sha256: createHash("sha256").update(archive).digest("hex"),
    });
    expect(figures?.buildMs).toBeGreaterThan(0);
  });

  it("asks for the bank's advice where Finance has confirmed no payment", async () => {
    const index = await indexOfOrder(invoiced({ paid: false }));
    expect(index).toContain("Nothing here for: payment advice.");
  });

  it("has an index without a history when no workflow runs the order", async () => {
    const head = "When | What happened | By";
    const orderNo = invoiced({ paid: true });
    expect(await indexOfOrder(orderNo)).toContain(head);
    const recordOf = () => Promise.resolve(null);
    expect(await indexOfOrder(orderNo, { recordOf })).not.toContain(head);
  });

  it("says that the invoice is missing when the workflow alone knows of one", async () => {
    // Its goods have left, and nobody has put the invoice on record.
    const wanted = [["SALES_INVOICE"]] as const;
    const index = {
      madeBy: "Mei Tan, Support",
      madeAt,
      wanted,
      synthetic: true,
    };
    const indexOf = (state: string) => {
      const order = dataset.orders.find(
        ({ sampleScreenState }) => sampleScreenState === state,
      );
      return indexOfOrder(order?.header.no ?? "", { index });
    };
    const missing = "Nothing here for: sales invoice.";
    expect(await indexOf("sample-shipped")).toContain(missing);
    expect(await indexOf("sample-closed")).not.toContain(missing);
    // This one is still to be packed, so nothing of it is missing yet.
    expect(await indexOf("sample-ready-to-pick")).not.toContain(missing);
  });
});

describe("the files of a pack", () => {
  it("are numbered without a gap where a paper has none, and the index says why", async () => {
    const plan = planOf([
      paper({ type: "PROFORMA_INVOICE", number: "4100" }),
      paper({ type: "AWB", file: { leftOut: "NO_FILE" } }),
      paper({
        type: "PACKING_LIST",
        file: fileOf(() => Promise.resolve(null)),
      }),
      paper({ type: "IMPORT_PERMIT", cameIn: null, file: null }),
      paper({
        type: "OTHER",
        file: fileOf(() => Promise.resolve(words("b")), "xlsx"),
      }),
    ]);
    const { build, finished } = buildOf(plan);
    const files = filesIn(await taken(build));
    expect([...files.keys()]).toEqual([
      "Index.pdf",
      "Other papers/01 Proforma invoice 4100.pdf",
      "Other papers/02 Other document.xlsx",
    ]);
    const index = await indexIn(files);
    expect(index).toContain(
      "Air waybill | 1 Nov 2026 | Nobody yet | No file kept",
    );
    expect(index).toContain(
      "Packing list | 1 Nov 2026 | Nobody yet | File missing or changed",
    );
    expect(index).toContain("Import permit | Due later | Not here yet");
    // What is only expected was not left out.
    expect(finished.mock.calls[0]?.[0]).toMatchObject({
      orders: 0,
      files: 2,
      leftOut: 2,
    });
  });

  it("are read one after the other, and none before its turn", async () => {
    const seen: string[] = [];
    const reads = (name: string) =>
      fileOf(() => {
        seen.push(`read ${name}`);
        return Promise.resolve(words(name));
      });
    const { build } = buildOf(
      planOf([paper({ file: reads("a") }), paper({ file: reads("b") })]),
    );
    for await (const piece of build.pieces()) {
      const text = Buffer.from(piece).toString("latin1");
      if (text === "a" || text === "b") seen.push(`sent ${text}`);
    }
    expect(seen).toEqual(["read a", "sent a", "read b", "sent b"]);
  });

  it("have the day and the time that their papers came in, in Singapore", async () => {
    const pieces = buildOf(planOf([paper({})])).build.pieces();
    const { value } = await pieces.next();
    const header = Buffer.from(value ?? []);
    const day = header.readUInt16LE(12);
    expect([
      (day >> 9) + 1980,
      (day >> 5) & 15,
      day & 31,
      header.readUInt16LE(10) >> 11,
    ]).toEqual([2026, 11, 1, 10]);
    await pieces.return();
  });

  it("let other work have a turn between two of them", async () => {
    let turns = 0;
    let done = false;
    const other = () => {
      turns += 1;
      if (!done) setImmediate(other);
    };
    const readIn: number[] = [];
    const file = fileOf(() => {
      readIn.push(turns);
      return Promise.resolve(words("a file"));
    });
    const papers = Array.from({ length: 20 }, () => paper({ file }));
    setImmediate(other);
    await taken(buildOf(planOf(papers)).build);
    done = true;
    expect(new Set(readIn).size).toBe(papers.length);
  });
});

describe("the record of a pack", () => {
  it("is written before the last piece, without which nothing opens the rest", async () => {
    const seen: string[] = [];
    const { build } = buildOf(planOf([paper({})]), {
      finished: () => {
        seen.push("recorded");
        return Promise.resolve();
      },
    });
    const pieces: Uint8Array[] = [];
    for await (const piece of build.pieces()) {
      pieces.push(piece);
      seen.push("piece");
    }
    expect(seen.slice(-2)).toEqual(["recorded", "piece"]);
    expect(seen.filter((what) => what === "recorded")).toHaveLength(1);
    expect(() => filesIn(Buffer.concat(pieces.slice(0, -1)))).toThrow(
      "Not an archive",
    );
    expect(filesIn(Buffer.concat(pieces)).size).toBe(2);
  });

  it("holds back the last piece when it cannot be written, and says that it broke off", async () => {
    const pieces: Uint8Array[] = [];
    const { build, brokenOff } = buildOf(planOf([paper({})]), {
      finished: () => Promise.reject(new Error("No database")),
    });
    await expect(async () => {
      for await (const piece of build.pieces()) pieces.push(piece);
    }).rejects.toThrow("No database");
    expect(() => filesIn(Buffer.concat(pieces))).toThrow("Not an archive");
    expect(brokenOff).toHaveBeenCalledTimes(1);
  });

  it("says what had left when whoever takes it goes away", async () => {
    const { build, finished, brokenOff } = buildOf(
      planOf([paper({}), paper({}), paper({})]),
    );
    const pieces = build.pieces();
    // The header and the bytes of the first file.
    const left = [await pieces.next(), await pieces.next()];
    // The header of the second is made, and nobody asks for more after it.
    await pieces.next();
    await pieces.return();
    const bytes = left.reduce(
      (sum, { value }) => sum + (value?.byteLength ?? 0),
      0,
    );
    expect(finished).not.toHaveBeenCalled();
    expect(brokenOff).toHaveBeenCalledTimes(1);
    expect(brokenOff.mock.calls[0]?.[0]).toMatchObject({ files: 1, bytes });
  });

  it("says that it broke off when a file cannot be reached", async () => {
    const { build, finished, brokenOff } = buildOf(
      planOf([
        paper({}),
        paper({
          file: fileOf(() => Promise.reject(new Error("The store is down"))),
        }),
      ]),
    );
    await expect(taken(build)).rejects.toThrow("The store is down");
    expect(finished).not.toHaveBeenCalled();
    expect(brokenOff).toHaveBeenCalledTimes(1);
  });

  it("is none when nothing had left", async () => {
    const down = paper({
      file: fileOf(() => Promise.reject(new Error("Down"))),
    });
    const failed = buildOf(planOf([down]));
    await expect(failed.build.pieces().next()).rejects.toThrow("Down");
    // The first piece was made, and nobody was there any more to take it.
    const gone = buildOf(planOf([paper({})]));
    const pieces = gone.build.pieces();
    expect((await pieces.next()).done).toBe(false);
    await pieces.return();
    for (const { finished, brokenOff } of [failed, gone]) {
      expect(finished).not.toHaveBeenCalled();
      expect(brokenOff).not.toHaveBeenCalled();
    }
  });

  it("counts the server's own work, and not how slowly the pack is taken", async () => {
    const { build, finished } = buildOf(planOf([paper({}), paper({})]));
    const pieces = build.pieces();
    const started = performance.now();
    while ((await pieces.next()).done !== true) {
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
    const all = performance.now() - started;
    // Six pieces before the last one were each taken in 60 ms or more.
    const [figures] = finished.mock.calls[0] ?? [];
    expect(all - (figures?.buildMs ?? all)).toBeGreaterThan(300);
  });

  it("counts what came before the first piece, in a whole pack and in one that broke off", async () => {
    const startedAt = performance.now() - 60_000;
    const whole = buildOf(planOf([paper({})]), { startedAt });
    await taken(whole.build);
    const down = paper({
      file: fileOf(() => Promise.reject(new Error("Down"))),
    });
    const half = buildOf(planOf([paper({}), down]), { startedAt });
    await expect(taken(half.build)).rejects.toThrow("Down");
    for (const row of [whole.finished, half.brokenOff]) {
      const [figures] = row.mock.calls[0] ?? [];
      expect(figures?.buildMs).toBeGreaterThanOrEqual(60_000);
      expect(figures?.buildMs).toBeLessThan(120_000);
    }
  });
});
