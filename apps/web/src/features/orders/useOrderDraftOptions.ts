import { useMemo } from "react";
import type { DraftOptions } from "@/components/form";
import { lineDraftOptions } from "@/components/lines-grid";

/**
 * What the typed draft of an order's form keeps. The unit comes with the stock of
 * a line's item, and the page writes it where a line holds none, so a draft
 * leaves it out as it does the stock. `version` ties the draft to what it was
 * typed over, such as one version of a document: it does not come back over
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
