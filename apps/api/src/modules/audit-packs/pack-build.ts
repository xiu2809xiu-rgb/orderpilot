import { createHash } from "node:crypto";
import { setImmediate as nextTurn } from "node:timers/promises";
import type { OrderRecord } from "../workflows/order-record-reader.js";
import type { FinishedPack, PackFigures } from "./audit-pack.auditor.js";
import { historyOf } from "./domain/pack-history.js";
import {
  drawIndex,
  type IndexedOrder,
  type PackIndexFacts,
  type PlacedPaper,
} from "./domain/pack-index.js";
import { INDEX_NAME, LOOSE_FOLDER, PackFolder } from "./domain/pack-names.js";
import type { PackPaper, PackPlan } from "./domain/pack-types.js";
import { ZipWriter } from "./domain/zip-writer.js";

export interface PackBuildParts {
  readonly plan: PackPlan;
  readonly index: Pick<
    PackIndexFacts,
    "madeBy" | "madeAt" | "wanted" | "synthetic"
  >;
  /** When the work on it began, by `performance.now()`. Finding its papers is part of it. */
  readonly startedAt: number;
  /** Null for an order that no workflow runs. */
  recordOf(orderNo: string): Promise<OrderRecord | null>;
  /** Called once: before the last piece of a finished pack leaves. */
  finished(pack: FinishedPack): Promise<void>;
  /** Called once instead, when something had left and the rest will not. */
  brokenOff(pack: PackFigures): Promise<void>;
}

/**
 * Makes one audit pack, piece by piece, as fast as it is taken: a stored file is
 * read when its turn comes and is gone from memory once it has left. The index
 * comes last, because only then is it known what became of each paper, and it is
 * listed first.
 *
 * The audit row is written before the last piece, which is the archive's own
 * list of its files. So a pack that arrives whole always has its row, and one
 * that broke off after something had left has a row that says so.
 */
export class PackBuild {
  private readonly zip = new ZipWriter();
  private readonly hash = createHash("sha256");
  private files = 0;
  private leftOut = 0;
  private bytes = 0;
  private workedMs = 0;
  private since: number;

  constructor(private readonly parts: PackBuildParts) {
    this.since = parts.startedAt;
  }

  async *pieces(): AsyncGenerator<Uint8Array, void, void> {
    const { plan, index } = this.parts;
    let recorded = false;
    try {
      const orders: IndexedOrder[] = [];
      for (const order of plan.orders) {
        const papers = yield* this.folder(order.orderNo, order.papers);
        const record = await this.parts.recordOf(order.orderNo);
        orders.push({
          order,
          papers,
          history: record === null ? [] : historyOf(record),
          paid: record !== null && record.flow.payment.confirmations.length > 0,
          invoiced: record !== null && wasInvoiced(record.flow),
        });
      }
      const loose = yield* this.folder(LOOSE_FOLDER, plan.loose);
      const pages = await drawIndex({
        ...index,
        title: plan.title,
        orders,
        loose,
      });
      yield* this.file(INDEX_NAME, pages, index.madeAt, true);
      const end = this.zip.end();
      this.count(end);
      this.worked();
      await this.parts.finished({
        ...this.figures(),
        leftOut: this.leftOut,
        sha256: this.hash.digest("hex"),
      });
      recorded = true;
      yield end;
    } finally {
      if (!recorded && this.bytes > 0) {
        await this.parts.brokenOff(this.figures());
      }
    }
  }

  /** The files of one folder, and what became of each paper. */
  private async *folder(
    name: string,
    papers: readonly PackPaper[],
  ): AsyncGenerator<Uint8Array, readonly PlacedPaper[], void> {
    const folder = new PackFolder();
    const placed: PlacedPaper[] = [];
    for (const paper of papers) {
      const { type, number, cameIn, file } = paper;
      if (file === null) {
        placed.push({ paper, fileName: null, leftOut: null });
        continue;
      }
      const bytes = "read" in file ? await file.read() : null;
      if (!("read" in file) || bytes === null) {
        this.leftOut += 1;
        const leftOut = "read" in file ? "DAMAGED" : file.leftOut;
        placed.push({ paper, fileName: null, leftOut });
        continue;
      }
      const fileName = folder.next(type, number, file.extension);
      yield* this.file(
        `${name}/${fileName}`,
        bytes,
        cameIn ?? this.parts.index.madeAt,
      );
      this.files += 1;
      placed.push({ paper, fileName, leftOut: null });
      // Drawing a paper keeps the server busy, and it has others to answer.
      await nextTurn();
    }
    return placed;
  }

  private *file(
    path: string,
    bytes: Uint8Array,
    at: Date,
    leading = false,
  ): Generator<Uint8Array, void, void> {
    for (const piece of this.zip.add(path, bytes, at, { leading })) {
      this.worked();
      yield piece;
      // Whoever takes the pieces may be slow. That time is not ours.
      this.since = performance.now();
      // The next one is asked for, so this one was taken. One that was made and
      // never taken has not left, and the trail must not say that it had.
      this.count(piece);
    }
  }

  private count(piece: Uint8Array): void {
    this.hash.update(piece);
    this.bytes += piece.byteLength;
  }

  /** What was done since the last piece was taken is the server's own work. */
  private worked(): void {
    this.workedMs += performance.now() - this.since;
  }

  private figures(): PackFigures {
    return {
      orders: this.parts.plan.orders.length,
      files: this.files,
      bytes: this.bytes,
      buildMs: Math.round(this.workedMs),
    };
  }
}

/** By its workflow. An order can have been invoiced without its invoice on record. */
function wasInvoiced({ steps }: OrderRecord["flow"]): boolean {
  return steps.some(({ key, state }) => key === "invoiced" && state === "done");
}
