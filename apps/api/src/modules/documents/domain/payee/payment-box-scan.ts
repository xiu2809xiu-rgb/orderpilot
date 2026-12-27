import type { BankDetailKey, PayeeDetailFind } from "@orderpilot/shared";
import { normaliseBankField } from "../../../governance/domain/bank-details.js";
import type { RuleBoard, RulePiece } from "../extraction/po-rule-pieces.js";
import { namesSpectra } from "../extraction/rule-parties.js";
import type { Segment } from "../text-layer.js";
import { OtherBanks } from "./other-banks.js";
import { isOurName, sameName } from "./payee-name.js";
import type { PrintedDetail, PrintedParties } from "./payment-box.js";
import { PaymentBoxLabels, type LabelHit } from "./payment-box-labels.js";
import { PaymentBoxNames } from "./payment-box-names.js";
import { PaymentBoxPlaces, type Line } from "./payment-box-places.js";
import {
  PaymentBoxValues,
  asMaybe,
  type FoundDetail,
} from "./payment-box-values.js";

/** One document while its payment box is read: what stands after each of its labels, and what that comes to (#633, ADR 0113). */
export class PaymentBoxScan {
  private readonly segments: ReadonlyMap<string, Segment>;
  private readonly names: PaymentBoxNames;
  private readonly values: PaymentBoxValues;
  private readonly otherBanks: OtherBanks;
  private readonly payees: Line[] = [];
  private readonly madeOutTo: Line[] = [];
  private readonly details: FoundDetail[] = [];

  constructor(board: RuleBoard, segments: readonly Segment[]) {
    this.segments = new Map(segments.map((one) => [one.id, one]));
    const labels = new PaymentBoxLabels();
    const places = new PaymentBoxPlaces(
      board,
      labels,
      (piece) => this.segments.get(piece.id) ?? null,
    );
    this.names = new PaymentBoxNames(labels, places);
    this.values = new PaymentBoxValues(labels, places);
    this.otherBanks = new OtherBanks(labels, places);
    for (const piece of board.pieces) {
      for (const hit of labels.in(piece)) this.take(piece, hit);
    }
  }

  parties(): PrintedParties {
    const [payee] = this.payees;
    const names = new Set(this.payees.map(({ text }) => sameName(text)));
    return {
      payeeName: payee !== undefined && names.size === 1 ? payee.text : null,
      payeeIsUs:
        payee !== undefined && this.payees.every(({ text }) => isOurName(text)),
      madeOutToUs: this.madeOutTo.some(({ text }) => namesSpectra(text)),
      payeeFromPicture: this.payees.some(({ piece }) =>
        this.isFromPicture(piece),
      ),
    };
  }

  /** How a detail is printed. Its number goes into `values`, and only when it can be taken as printed. */
  detail(
    key: BankDetailKey,
    values: Map<BankDetailKey, string>,
  ): PrintedDetail {
    const all = this.details.filter((one) => one.key === key);
    const likely = all.filter(({ standing }) => standing !== "unlikely");
    const sure = likely.filter(({ standing }) => standing === "sure");
    const typed = sure.find(({ piece }) => !this.isFromPicture(piece));
    const shown = typed ?? likely[0] ?? all[0];
    if (shown === undefined) {
      return { key, found: "none", page: null, box: null, segmentIds: [] };
    }
    const different = new Set(
      likely.map(({ text }) => normaliseBankField(key, text)),
    );
    let found: PayeeDetailFind = "read";
    if (sure.length === 0) found = "unclear";
    else if (different.size > 1) found = "several";
    else if (typed === undefined) found = "picture";
    if (found === "read") values.set(key, shown.text);
    return {
      key,
      found,
      page: shown.piece.page,
      box: this.segments.get(shown.piece.id)?.box ?? null,
      segmentIds: [shown.piece.id],
    };
  }

  /** A piece without a segment is not known to be the page's own text, so it does not count as such. */
  private isFromPicture(piece: RulePiece): boolean {
    const segment = this.segments.get(piece.id);
    return (
      segment === undefined ||
      segment.flags.some(({ flag }) => flag === "model_read")
    );
  }

  private take(piece: RulePiece, hit: LabelHit): void {
    this.otherBanks.watch(piece, hit);
    const { target } = hit.label;
    if (target === null || target === "otherBank") return;
    if (target === "payee" || target === "madeOutTo") {
      const name = this.names.after(piece, hit);
      if (name === null) return;
      (target === "payee" ? this.payees : this.madeOutTo).push(name);
      return;
    }
    const isOthers = this.otherBanks.hold(piece);
    for (const one of this.values.after(piece, hit, target)) {
      this.details.push(
        isOthers
          ? { ...one, standing: "unlikely" }
          : hit.sure
            ? one
            : asMaybe(one),
      );
    }
  }
}
