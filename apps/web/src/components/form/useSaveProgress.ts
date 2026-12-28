import type { FieldValues, UseFormReturn } from "react-hook-form";
import { useProgress, type Progress } from "@/components/common/useProgress";

/** The save a form started last: which one, when it has several, and whether it went through. */
interface LastSave {
  by: string | undefined;
  through: boolean;
}

// Keyed by the form's control, as the store of its lookups is. It is written
// before the form says that it is submitting, or that it no longer is, so the
// drawing that follows reads what is true by then.
const lastSaves = new WeakMap<object, LastSave>();

export function noteSave(control: object, by?: string): void {
  lastSaves.set(control, { by, through: false });
}

export function noteSaveWentThrough(control: object): void {
  const last = lastSaves.get(control);
  if (last) last.through = true;
}

/**
 * What a form's Save button shows: a ring while the save runs, and a tick once
 * it went through. A form with more than one save asks `by` which button it is.
 */
export function useSaveProgress<T extends FieldValues, O = T>(
  form: UseFormReturn<T, unknown, O>,
  isSubmitting: boolean,
): { progress: Progress; by: string | undefined } {
  const last = lastSaves.get(form.control);
  return { progress: useProgress(isSubmitting, !last?.through), by: last?.by };
}
