import { useRef } from "react";
import type { FieldValues, UseFormReturn } from "react-hook-form";
import {
  applyServerError,
  showInvalidOnForm,
  type PathMap,
} from "./serverErrors";
import { pendingLookupsOf } from "./pendingLookups";
import type { DraftControl } from "./useDraft";
import { isSameViewer, useMountViewer } from "./useViewerChanged";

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
  { onSave, onSaved, draft, serverPaths }: FormSaveOptions<O, R>,
): () => Promise<void> {
  const mountViewer = useMountViewer();
  // What the person had when they pressed Save. Fields stay editable during a
  // save, and whatever is typed meanwhile was never sent.
  const sent = useRef<T | null>(null);
  const pending = pendingLookupsOf(form.control);
  // A ref, not state: two presses can come before a render.
  const busy = useRef(false);
  const submit = form.handleSubmit(
    async (values) => {
      // Someone else signed in over this form: these are not their values to send.
      if (!isSameViewer(mountViewer)) return;
      let result: R;
      try {
        result = await onSave(values);
      } catch (error) {
        applyServerError(error, form, serverPaths);
        return;
      }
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
    },
  );
  const release = () => {
    busy.current = false;
  };
  return () => {
    if (busy.current) return Promise.resolve();
    busy.current = true;
    if (pending.count === 0) {
      // The common path stays synchronous: nothing may slip in before submit.
      sent.current = structuredClone(form.getValues());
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
        return submit();
      })
      .finally(() => {
        pending.setSaveWaiting(false);
        release();
      });
  };
}
