import { EVAL_FOLDERS, loadCases } from "./eval-catalogue.js";
import { loadInjectionCases } from "./injection-catalogue.js";
import { loadTypeCases } from "./type-catalogue.js";
import { loadTypedFieldCases } from "./typed-fields-catalogue.js";

// The list of cases promptfoo runs, in the order of the report: the PO figure's
// cases, then the type figure's (ids start types/), then the typed-field
// figures' (ids start typed-fields/). Each gate reads only its own prefix.

export function caseIdsOf(
  folders: typeof EVAL_FOLDERS = EVAL_FOLDERS,
): string[] {
  return [
    ...loadCases(folders),
    ...loadTypeCases(folders),
    ...loadTypedFieldCases(folders),
    ...loadInjectionCases(folders),
  ].map((c) => c.id);
}
