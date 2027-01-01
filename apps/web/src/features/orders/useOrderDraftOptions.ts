import { useMemo } from "react";
import type { DraftOptions } from "@/components/form";
import { lineDraftOptions } from "@/components/lines-grid";

/**
 * What the typed draft of an order's form keeps. A poll writes the stock and the
 * unit into the form, and neither is the person's to keep: a poll never writes a
 * draft, and the page fills both in again. `version` ties the draft to what it
 * was typed over, such as one version of a document: it does not come back over
 * another.
 */
export function useOrderDraftOptions(
  priceMasked: boolean,
  version?: number,
): DraftOptions {
  return useMemo(() => {
    const base = lineDraftOptions("lines", priceMasked);
    return {
      ...base,
      filled: [...base.filled, "lines.*.unit"],
      ...(version === undefined ? {} : { version }),
    };
  }, [priceMasked, version]);
}
