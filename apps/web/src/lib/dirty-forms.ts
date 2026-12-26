// A registry of forms with unsaved changes, so that something outside a form,
// such as signing out, can ask before it takes the changes away.
interface OpenForm {
  readonly isDirty: () => boolean;
  readonly discard: (() => void) | undefined;
}

const forms = new Set<OpenForm>();

/**
 * Registers a form's "is it changed?" check. Returns the way to unregister. A
 * form that keeps what is typed, to bring it back when it opens again, also
 * says how to drop that.
 */
export function registerDirtyForm(
  isDirty: () => boolean,
  discard?: () => void,
): () => void {
  const form: OpenForm = { isDirty, discard };
  forms.add(form);
  return () => {
    forms.delete(form);
  };
}

/** True when a form is open, changed or not. */
export const anyFormOpen = (): boolean => forms.size > 0;

/** True when any open form holds changes that were not saved. */
export function anyFormDirty(): boolean {
  return [...forms].some((form) => form.isDirty());
}

/** Drops what was typed and not saved, once the person has agreed to lose it: no form brings it back. */
export function discardUnsaved(): void {
  for (const form of [...forms]) {
    if (form.isDirty()) form.discard?.();
  }
}
