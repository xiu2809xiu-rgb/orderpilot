import type { OrderSourceDocument } from "@orderpilot/shared";
import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "@/lib/api/errors";
import { todayInSingapore } from "@/lib/format";
import type { OrderFormInput } from "./orderFormSchema";
import { seedRefusalOf, type SeedRefusal } from "./seedRefusal";
import {
  seededDefaults,
  seededDraftKey,
  type OrderSeed,
} from "./seededOrderValues";

/** What the order form needs of a seed: where it starts, where it keeps a draft, and what a save sends. */
export interface SeededOrder {
  seed: OrderSeed;
  defaults: OrderFormInput;
  draftKey: string;
  /** A draft kept for another version of the document never covers this seed. */
  draftVersion: number;
  /** True when the document holds warnings the person must say they checked. */
  needsCheck: boolean;
  checked: boolean;
  setChecked: (checked: boolean) => void;
  /** True after a save was refused for the box, until it is ticked. */
  checkRefused: boolean;
  refusal: SeedRefusal | null;
  /** The part of the create body that names the document. Throws a refusal when the box is not ticked. */
  sourcePart: () => { sourceDocument: OrderSourceDocument };
  /** The server's refusal in the form's words, or null when the error is not one of this path. */
  explain: (error: unknown) => ApiError | null;
}

/**
 * The state of a form started from a confirmed PO: its defaults, its draft, the
 * box that says the warnings were checked, and the refusals of the save. The
 * box is not a form field, so a seeded save cannot send a checked box that
 * was never shown.
 */
export function useSeededOrder(seed: OrderSeed): SeededOrder {
  const { t } = useTranslation("orders");
  const defaults = useMemo(
    () => seededDefaults(seed, todayInSingapore()),
    [seed],
  );
  const [checked, setCheckedState] = useState(false);
  const [checkRefused, setCheckRefused] = useState(false);
  const [refusal, setRefusal] = useState<SeedRefusal | null>(null);
  const needsCheck = seed.document.warnings.length > 0;
  const { id, version, warnings } = seed.document;

  const setChecked = useCallback((next: boolean) => {
    setCheckedState(next);
    if (next) setCheckRefused(false);
  }, []);

  const sourcePart = useCallback(() => {
    setRefusal(null);
    if (needsCheck && !checked) {
      setCheckRefused(true);
      throw new ApiError(
        "VALIDATION_FAILED",
        t("fromPo.refusal.warnings_not_checked"),
        400,
        "",
      );
    }
    return {
      sourceDocument: {
        id,
        version,
        warningsChecked: needsCheck ? [...warnings] : [],
      },
    };
  }, [checked, id, needsCheck, t, version, warnings]);

  const explain = useCallback(
    (error: unknown): ApiError | null => {
      const found = seedRefusalOf(error);
      if (found === null || !(error instanceof ApiError)) return null;
      setRefusal(found);
      if (found.code === "warnings_not_checked") setCheckRefused(true);
      const words = t(`fromPo.refusal.${found.code}`);
      // The PO number's refusal sits on its field, the others on the form.
      const details =
        found.code === "po_number_differs"
          ? [{ path: "externalDocumentNo", message: words }]
          : [];
      return new ApiError(
        error.code,
        words,
        error.status,
        error.traceId,
        details,
      );
    },
    [t],
  );

  return {
    seed,
    defaults,
    draftKey: seededDraftKey(id),
    draftVersion: version,
    needsCheck,
    checked,
    setChecked,
    checkRefused,
    refusal,
    sourcePart,
    explain,
  };
}
