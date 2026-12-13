/** Why a printed value could not be turned into a stored one. */
export type ValueProblem = "date_ambiguous" | "number_ambiguous" | "bad_format";

/**
 * What a reader made of a printed value. A reader that cannot tell two
 * readings apart, or does not know the format, gives a problem and no value:
 * a person enters it. `fromSymbol` is set for a currency read from "$" alone.
 */
export type Reading =
  | { readonly ok: true; readonly value: string; readonly fromSymbol: boolean }
  | { readonly ok: false; readonly problem: ValueProblem };

export const readOk = (value: string, fromSymbol = false): Reading => ({
  ok: true,
  value,
  fromSymbol,
});

export const readProblem = (problem: ValueProblem): Reading => ({
  ok: false,
  problem,
});
