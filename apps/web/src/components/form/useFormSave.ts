import { useRef } from "react";
import type { FieldPath, FieldValues, UseFormReturn } from "react-hook-form";
import { getI18n } from "react-i18next";
import {
  applyServerError,
  showInvalidOnForm,
  type PathMap,
} from "./serverErrors";
import { pendingLookupsOf } from "./pendingLookups";
import type { DraftControl } from "./useDraft";
import { noteSave, noteSaveWentThrough } from "./useSaveProgress";
import { isSameViewer, useMountViewer } from "./useViewerChanged";

/**
 * What `onSave` answers when it took the checked values and saved nothing, as a
 * comparison does. The form stays as it was typed and keeps its draft.
 */
export const NOT_SAVED = Symbol("not saved");

interface FormSaveOptions<O, R> {
  /** Sends the checked values. A throw lands on the form through `applyServerError`. */
  onSave: (values: O) => Promise<R>;
  /** Runs after the form is clean, so it can navigate without being asked. */
  onSaved?: (result: R) => void | Promise<void>;
  draft?: DraftControl;
  /**
   * The server's field paths where the form calls them something else, such as
   * { customerNo: "customer", "lines.*.itemNo": "lines.*.item" }.
   */
  serverPaths?: PathMap;
  /** Names this save where a form has more than one, so its own button shows it. */
  name?: string;
}

/**
 * The one way a form saves. Valid values go to `onSave`. On success the draft
 * goes and the saved values become the form's clean state, so leaving no longer
 * asks. On failure the errors land on the form and the draft stays.
 *
 * A save pressed while a lookup field is still resolving its typed text waits
 * for the answer, then runs once. Validating at the press would see a field
 * with no record, flag it, and lose the press when the answer cleared the flag.
 */
export function useFormSave<T extends FieldValues, O = T, R = unknown>(
  form: UseFormReturn<T, unknown, O>,
  { onSave, onSaved, draft, serverPaths, name }: FormSaveOptions<O, R>,
): () => Promise<void> {
  const mountViewer = useMountViewer();
  // What the person had when they pressed Save. Fields stay editable during a
  // save, and whatever is typed meanwhile was never sent.
  const sent = useRef<T | null>(null);
  const pending = pendingLookupsOf(form.control);
  // A ref, not state: two presses can come before a render.
  const busy = useRef(false);
  // The words each such field showed when Save was pressed: a screen may have
  // said more than the kit's line, and the schema's pass clears them.
  const words = useRef(new Map<string, string>());
  const noteUnmatched = () => {
    const fallback = getI18n().t("lookup.notChosen", { ns: "form" });
    words.current = new Map(
      pending.unmatchedNames.map((name) => [
        name,
        form.getFieldState(name as FieldPath<T>).error?.message ?? fallback,
      ]),
    );
  };
  /**
   * A lookup holding text that names no record keeps the save back, whatever
   * the schema says: the text is not in the values, so a line or a field that
   * holds only that text looks empty to it. Runs after the form's own errors,
   * which would otherwise replace the lookup's, and the first such field takes
   * the focus as any invalid field does.
   */
  const holdForUnmatched = (): boolean => {
    const names = [...words.current.keys()];
    if (names.length === 0) return false;
    names.forEach((name) => {
      // The schema's own words for the field, if it has some, stay.
      if (form.getFieldState(name as FieldPath<T>).error) return;
      form.setError(name as FieldPath<T>, {
        type: "lookup",
        message: words.current.get(name),
      });
    });
    const first = names
      .map((name) => ({ name, node: document.getElementsByName(name)[0] }))
      .sort((a, b) =>
        !a.node || !b.node || a.node === b.node
          ? 0
          : a.node.compareDocumentPosition(b.node) &
              Node.DOCUMENT_POSITION_FOLLOWING
            ? -1
            : 1,
      )[0];
    if (first) form.setFocus(first.name as FieldPath<T>);
    return true;
  };
  const submit = form.handleSubmit(
    async (values) => {
      if (holdForUnmatched()) return;
      // Someone else signed in over this form: these are not their values to send.
      if (!isSameViewer(mountViewer)) return;
      let result: R;
      try {
        result = await onSave(values);
      } catch (error) {
        applyServerError(error, form, serverPaths);
        return;
      }
      if (result === NOT_SAVED) return;
      noteSaveWentThrough(form.control);
      // The sent values become the clean state; later typing stays unsaved.
      const saved = sent.current ?? form.getValues();
      const typedSince =
        JSON.stringify(form.getValues()) !== JSON.stringify(saved);
      form.reset(saved, { keepValues: true, keepDirty: typedSince });
      draft?.settle(saved);
      await onSaved?.(result);
    },
    (errors) => {
      showInvalidOnForm(errors, form);
      holdForUnmatched();
    },
  );
  const release = () => {
    busy.current = false;
  };
  return () => {
    if (busy.current) return Promise.resolve();
    busy.current = true;
    noteSave(form.control, name);
    if (pending.count === 0) {
      // The common path stays synchronous: nothing may slip in before submit.
      sent.current = structuredClone(form.getValues());
      noteUnmatched();
      // finally, not then(release, release): a handler on the promise itself
      // would mark a throwing onSaved as handled, and a `void save()` caller
      // would stop hearing about it.
      return submit().finally(release);
    }
    pending.setSaveWaiting(true);
    return pending
      .settled()
      .then(() => {
        // After the wait, so it holds the record the lookup picked.
        sent.current = structuredClone(form.getValues());
        noteUnmatched();
        return submit();
      })
      .finally(() => {
        pending.setSaveWaiting(false);
        release();
      });
  };
}
