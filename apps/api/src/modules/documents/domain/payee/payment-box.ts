import {
  BANK_DETAIL_KEYS,
  type BankDetailKey,
  type PayeeDetailFind,
} from "@orderpilot/shared";
import type { Box } from "../text-layer.js";

/** Where a detail is printed and whether it can be taken as printed. The number itself is not here. */
export interface PrintedDetail {
  readonly key: BankDetailKey;
  readonly found: PayeeDetailFind;
  readonly page: number | null;
  readonly box: Box | null;
  readonly segmentIds: readonly string[];
}

/** Who a paper names: the payee, and the one it is made out to. */
export interface PrintedParties {
  /** The payee's name as printed, or null when none or two different ones are. */
  readonly payeeName: string | null;
  /** The money is asked for Spectra. */
  readonly payeeIsUs: boolean;
  /** Spectra is the one asked to pay. */
  readonly madeOutToUs: boolean;
  /** A model read the payee's name from a picture: good enough to suggest, never to spare a person the question. */
  readonly payeeFromPicture: boolean;
}

/**
 * What a page says about being paid. The numbers are private, so that printing
 * or serialising the object shows none, and `printedValue` is the only way to
 * one: to seal it, and for nothing else.
 */
export class PaymentBox {
  readonly #values: ReadonlyMap<BankDetailKey, string>;

  constructor(
    readonly parties: PrintedParties,
    readonly details: readonly PrintedDetail[],
    values: ReadonlyMap<BankDetailKey, string>,
  ) {
    this.#values = values;
  }

  /** A paper that the rules did not look at, so a person says what it prints. */
  static unread(): PaymentBox {
    return new PaymentBox(
      {
        payeeName: null,
        payeeIsUs: false,
        madeOutToUs: false,
        payeeFromPicture: false,
      },
      BANK_DETAIL_KEYS.map((key) => ({
        key,
        found: "unclear",
        page: null,
        box: null,
        segmentIds: [],
      })),
      new Map(),
    );
  }

  /** The number as printed, only for a detail that was `read`. */
  printedValue(key: BankDetailKey): string | null {
    return this.#values.get(key) ?? null;
  }
}
