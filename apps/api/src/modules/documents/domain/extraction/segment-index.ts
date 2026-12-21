import {
  DOCUMENT_HIDDEN_REASONS,
  type DocumentLegibility,
} from "@orderpilot/shared";
import type { HiddenReason, IndexedPage, Segment } from "../text-layer.js";
import { matchTextOf, type MatchText } from "./text-match.js";

/** What the rules read of a stored page. `DocumentRepository.pagesOf` returns pages that fit. */
export type ReadPage = Pick<IndexedPage, "pageNo" | "segments">;

/** A segment with its page, its place in the document and what matching needs. */
export interface IndexedSegment {
  readonly segment: Segment;
  readonly pageNo: number;
  /** Its place in the document, from 0, in id order. */
  readonly order: number;
  readonly match: MatchText;
  /** In the order of DOCUMENT_HIDDEN_REASONS, each once. */
  readonly hidden: readonly HiddenReason[];
  readonly rotated: boolean;
  /** How legible the model said this line was, or null for a line that is not model-read. */
  readonly modelRead: DocumentLegibility | null;
}

const ID = /^s([1-9]\d*)$/;

function numberOf(segment: Segment): number {
  const found = ID.exec(segment.id);
  if (found?.[1] === undefined) {
    throw new RangeError(`Not a segment id: ${segment.id}`);
  }
  return Number(found[1]);
}

function modelReadOf(segment: Segment): DocumentLegibility | null {
  for (const flag of segment.flags) {
    if (flag.flag === "model_read") return flag.legibility;
  }
  return null;
}

const LEGIBILITY_RANK: Readonly<Record<DocumentLegibility, number>> = {
  unsure: 0,
  faint: 1,
  clear: 2,
};

/** The least legible of the lines a value is cited from, or null when none is model-read. */
export function worstLegibility(
  entries: readonly Pick<IndexedSegment, "modelRead">[],
): DocumentLegibility | null {
  let worst: DocumentLegibility | null = null;
  for (const { modelRead } of entries) {
    if (modelRead === null) continue;
    if (worst === null || LEGIBILITY_RANK[modelRead] < LEGIBILITY_RANK[worst]) {
      worst = modelRead;
    }
  }
  return worst;
}

/** Every segment of a document by id, for the checks that follow a model's citations. */
export class SegmentIndex {
  private readonly byId = new Map<string, IndexedSegment>();
  private readonly ordered: IndexedSegment[];

  constructor(pages: readonly ReadPage[]) {
    const all = pages
      .flatMap((page) =>
        page.segments.map((segment) => ({
          segment,
          pageNo: page.pageNo,
          number: numberOf(segment),
        })),
      )
      .sort((a, b) => a.number - b.number);
    this.ordered = all.map(({ segment, pageNo }, order) => {
      if (this.byId.has(segment.id)) {
        throw new RangeError(`The segment id ${segment.id} is used twice.`);
      }
      const reasons = new Set(
        segment.flags.flatMap((f) => (f.flag === "hidden" ? [f.reason] : [])),
      );
      const entry: IndexedSegment = {
        segment,
        pageNo,
        order,
        match: matchTextOf(segment.text),
        hidden: DOCUMENT_HIDDEN_REASONS.filter((r) => reasons.has(r)),
        rotated: segment.flags.some((f) => f.flag === "rotated"),
        modelRead: modelReadOf(segment),
      };
      this.byId.set(segment.id, entry);
      return entry;
    });
  }

  get(id: string): IndexedSegment | undefined {
    return this.byId.get(id);
  }

  /** In document order. */
  all(): readonly IndexedSegment[] {
    return this.ordered;
  }
}
