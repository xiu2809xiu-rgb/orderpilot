import { Injectable } from "@nestjs/common";
import type {
  OrderDocument,
  SyntheticDataset,
} from "@orderpilot/synthetic-data";
import { DOCUMENT_KINDS, drawPaper } from "@orderpilot/synthetic-documents";
import type { DocumentKind } from "@orderpilot/synthetic-documents";
import type { PackFile } from "./domain/pack-types.js";

/** About what a drawn paper weighs, to say how large a pack is before any is drawn. */
const DRAWN_BYTES = 20_000;

/**
 * The files of the sample orders' papers. A sample has no stored file, so its
 * paper is drawn from the set of the day, with the number and the day that the
 * app shows. It is kept until the set changes: a month holds hundreds, and each
 * takes about a hundredth of a second or more to draw.
 */
@Injectable()
export class SamplePapers {
  private readonly drawn = new WeakMap<
    SyntheticDataset,
    Map<string, Uint8Array>
  >();

  /** Null for a kind that nobody can draw: an air waybill, a bill of lading, a payment advice or a permit. */
  fileOf(dataset: SyntheticDataset, paper: OrderDocument): PackFile | null {
    const kind = DOCUMENT_KINDS.find((drawable) => drawable === paper.type);
    if (kind === undefined) return null;
    return {
      extension: "pdf",
      byteSize: DRAWN_BYTES,
      read: () => this.draw(dataset, paper.orderNo, kind),
    };
  }

  private async draw(
    dataset: SyntheticDataset,
    orderNo: string,
    kind: DocumentKind,
  ): Promise<Uint8Array> {
    const papers = this.drawn.get(dataset) ?? new Map<string, Uint8Array>();
    this.drawn.set(dataset, papers);
    const key = `${orderNo} ${kind}`;
    const kept = papers.get(key);
    if (kept) return kept;
    const paper = await drawPaper(dataset, orderNo, kind);
    papers.set(key, paper);
    return paper;
  }
}
