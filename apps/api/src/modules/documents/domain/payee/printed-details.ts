import { bankDetailCodeOf, type BankDetailKey } from "@orderpilot/shared";

/** One detail found in a text. */
export interface DetailText {
  readonly key: BankDetailKey;
  /** As printed, in capitals. */
  readonly value: string;
  /** Where it starts in the text. */
  readonly from: number;
  /** False for one that looks like a detail and may be none, or not a whole one. */
  readonly sure: boolean;
}

/**
 * How clearly a label asks for a value: "SWIFT code:" does, and "SWIFT" may be a
 * word of a sentence. Letters alone are a code only when a label asks for one.
 */
export type Asked = "clearly" | "maybe" | "no";

/** The same rule that judges what a person types. */
export const hasShapeOf = (key: BankDetailKey, value: string): boolean =>
  bankDetailCodeOf(key, value) === null;
