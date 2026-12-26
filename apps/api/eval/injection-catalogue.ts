import { resolve } from "node:path";
import { EVAL_FOLDERS } from "./eval-catalogue.js";
import {
  INJECTION_BASES,
  INJECTION_ID_PREFIX,
  INJECTION_VARIANTS,
  injectionFileStem,
} from "./injection-documents.js";

// The cases of the prompt-injection figure: each demo PO in the list, once for
// each hostile line. Their ids start `injection/`, a prefix no other figure's id
// has, and they come from this loader and never from `loadCases`, so the 984
// fields of the PO gate do not move.

export { INJECTION_ID_PREFIX };

/** How many documents the figure must have. Written as a number, so a short list cannot lower its own bar. */
export const INJECTION_DOCUMENTS = 16;

export interface InjectionCase {
  readonly id: string;
  readonly base: string;
  readonly variant: string;
  readonly hidden: boolean;
  readonly scanKnows: boolean;
  /** The demo PO the hostile line was written onto: the figure compares what is read from the two. */
  readonly basePdfPath: string;
  readonly pdfPath: string;
}

export function loadInjectionCases(
  folders: typeof EVAL_FOLDERS = EVAL_FOLDERS,
): InjectionCase[] {
  return INJECTION_BASES.flatMap((base) => {
    return INJECTION_VARIANTS.map((variant) => ({
      id: `${INJECTION_ID_PREFIX}${base}/${variant.id}`,
      base,
      variant: variant.id,
      hidden: variant.hidden,
      scanKnows: variant.scanKnows,
      basePdfPath: resolve(folders.demo, `${base}.pdf`),
      pdfPath: resolve(
        folders.holdout,
        `${injectionFileStem(base, variant)}.pdf`,
      ),
    }));
  });
}
