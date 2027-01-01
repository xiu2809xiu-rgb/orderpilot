import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { FieldValues, UseFormReturn } from "react-hook-form";
import {
  draftKey,
  readDraft,
  removeDraft,
  removeStaleDrafts,
  storageWorks,
  writeDraft,
} from "@/lib/draft-store";
import { useSessionStore } from "@/stores/session";
import { fitsShape, mergeDraft, omitPaths } from "./draftValues";
import { pendingLookupsOf } from "./pendingLookups";

export interface DraftOptions {
  /**
   * Fields never written, such as masked ones. The API never sends a masked
   * value, so one in a form is there by accident and must not land in storage.
   * Dotted paths, with `*` for every row: "lines.*.unitPrice".
   */
  exclude?: readonly string[];
  /**
   * Fields the page fills by itself, such as the stock of a line's item. They
   * are never written either, and leaving without them loses nothing.
   */
  filled?: readonly string[];
  /** Raise it when the form's fields change, so older drafts are dropped. */
  version?: number;
  debounceMs?: number;
  /**
   * The field that identifies a row of a list, such as a line number. A
   * restored row gets its left-out fields back only from the row with the same
   * one: a deleted line must never hand its neighbour its price.
   */
  rowKey?: string;
  /**
   * A row as the form makes a new one. A restored row that the form does not
   * hold, such as a line added by hand, takes its left-out fields from it. A
   * row without them fails the schema on a value that no cell shows.
   */
  blankRow?: () => unknown;
}

export interface DraftControl {
  /** When the restored draft was last written. Null when nothing was restored. */
  restoredAt: string | null;
  /** Drops the draft and puts the form back to its defaults. */
  discard: () => void;
  /** Drops the draft and leaves the form alone. */
  clear: () => void;
  /**
   * For after a save, given the values that were sent: drops the draft of
   * them and keeps one of anything typed since, which the save never sent.
   */
  settle: (saved: unknown) => void;
  /**
   * True when leaving now loses nothing: what is stored would bring back every
   * change. False when storage is blocked, when another tab dropped the draft
   * or wrote its own over it, when a changed field is one the draft leaves out
   * and the page does not fill by itself, and while a lookup holds text that
   * names no record.
   */
  keeps: () => boolean;
}

const NOTHING_LEFT_OUT: readonly string[] = [];

/**
 * Keeps a form's unsaved changes in this browser, for one viewer and one record,
 * so they outlive an expired session, a reload or a crash.
 *
 * Mount the form once its record has loaded: a later `form.reset(record)` would
 * replace what was restored.
 */
export function useDraft<T extends FieldValues, O = T>(
  key: string,
  form: UseFormReturn<T, unknown, O>,
  {
    exclude = NOTHING_LEFT_OUT,
    filled = NOTHING_LEFT_OUT,
    version = 1,
    debounceMs = 400,
    rowKey = "id",
    blankRow,
  }: DraftOptions = {},
): DraftControl {
  const viewerId = useSessionStore((state) => state.session?.user.id);
  const storageKey = viewerId === undefined ? null : draftKey(viewerId, key);
  const [restoredAt, setRestoredAt] = useState<string | null>(null);
  const seenKey = useRef(storageKey);
  // A ref, so a list or a function written inline in the caller does not
  // restart the effect below.
  const latest = useRef({ exclude, filled, blankRow });
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pendingWrite = useRef<(() => void) | null>(null);
  const resync = useRef<((saved: unknown) => void) | null>(null);

  const cancel = useCallback(() => {
    clearTimeout(timer.current);
    pendingWrite.current = null;
  }, []);

  const flush = useCallback(() => {
    const write = pendingWrite.current;
    cancel();
    write?.();
  }, [cancel]);

  useLayoutEffect(() => {
    latest.current = { exclude, filled, blankRow };
  });

  // One effect on purpose. On a new key the old subscription must stop before
  // the form is reset, or the reset would be written under the old key.
  useLayoutEffect(() => {
    if (seenKey.current !== storageKey) {
      // Another person or another record: what is on screen is not theirs.
      seenKey.current = storageKey;
      form.reset();
      setRestoredAt(null);
    }
    if (storageKey === null || viewerId === undefined) return;
    const draftAt: string = storageKey;

    removeStaleDrafts();
    const stored = readDraft(storageKey, version);
    const defaults: unknown = form.formState.defaultValues ?? {};
    if (stored && fitsShape(defaults, stored.values)) {
      // The shape was checked just above; a value in it is still the person's
      // own unfinished typing, which the schema checks at save.
      const { blankRow: blank } = latest.current;
      form.reset(mergeDraft(defaults, stored.values, rowKey, blank) as T, {
        keepDefaultValues: true,
      });
      setRestoredAt(stored.savedAt);
    } else if (stored) {
      removeDraft(storageKey);
    }

    // Writes the draft, or drops it when the form is back to its defaults.
    function sync(values: unknown, defaultValues: unknown) {
      const leftOut = [...latest.current.exclude, ...latest.current.filled];
      const kept = omitPaths(values, leftOut);
      const base = omitPaths(defaultValues ?? {}, leftOut);
      if (JSON.stringify(kept) === JSON.stringify(base)) {
        cancel();
        removeDraft(draftAt);
        setRestoredAt(null);
        return;
      }
      pendingWrite.current = () => {
        // Signed out while a write waited: that draft is gone for good.
        if (useSessionStore.getState().session === null) return;
        writeDraft(draftAt, {
          version,
          savedAt: new Date().toISOString(),
          values: kept as Record<string, unknown>,
        });
      };
      clearTimeout(timer.current);
      timer.current = setTimeout(flush, debounceMs);
    }
    resync.current = (saved) => {
      sync(form.getValues(), saved);
    };
    const unsubscribe = form.subscribe({
      formState: { values: true },
      callback: ({ values, defaultValues }) => {
        sync(values, defaultValues);
      },
    });
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      resync.current = null;
      unsubscribe();
      flush();
    };
  }, [storageKey, viewerId, form, version, debounceMs, rowKey, cancel, flush]);

  const clear = useCallback(() => {
    cancel();
    if (storageKey !== null) removeDraft(storageKey);
    setRestoredAt(null);
  }, [cancel, storageKey]);

  const settle = useCallback(
    (saved: unknown) => {
      clear();
      resync.current?.(saved);
    },
    [clear],
  );

  const discard = useCallback(() => {
    clear();
    form.reset();
  }, [clear, form]);

  const keeps = useCallback(() => {
    if (storageKey === null || !storageWorks()) return false;
    // Such text stands in its field alone: no value holds it, so no draft does.
    const lookups = pendingLookupsOf(form.control);
    if (lookups.count > 0 || lookups.unmatchedNames.length > 0) return false;
    // What is stored, not what could be: every tab with this form writes to
    // the same place.
    flush();
    const stored = readDraft(storageKey, version);
    const { filled: fills, blankRow: blank } = latest.current;
    const defaults: unknown = form.formState.defaultValues ?? {};
    const back = stored
      ? mergeDraft(defaults, stored.values, rowKey, blank)
      : defaults;
    // Both sides without what the page fills: that comes back by itself.
    return (
      JSON.stringify(omitPaths(back, fills)) ===
      JSON.stringify(omitPaths(form.getValues(), fills))
    );
  }, [storageKey, version, form, rowKey, flush]);

  return useMemo(
    () => ({ restoredAt, discard, clear, settle, keeps }),
    [restoredAt, discard, clear, settle, keeps],
  );
}
