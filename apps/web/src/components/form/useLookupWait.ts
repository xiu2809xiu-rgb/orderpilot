import { useEffect, useMemo, useRef } from "react";
import { pendingLookupsOf } from "./pendingLookups";

/**
 * One lookup field's wait for its search, told to the form it belongs to. It is
 * the only thing that starts or ends it, so what the field believes and what a
 * waiting save believes cannot drift apart. A field that leaves the page ends
 * its wait, so a save is never held for a lookup that is gone.
 */
export function useLookupWait(control: object) {
  const store = pendingLookupsOf(control);
  const end = useRef<(() => void) | null>(null);

  useEffect(
    () => () => {
      end.current?.();
      end.current = null;
    },
    [],
  );

  return useMemo(
    () => ({
      active: () => end.current !== null,
      /** `giveUp` runs if a save stops waiting for this lookup at the limit. */
      begin: (giveUp?: () => void) => {
        end.current ??= store.begin(() => {
          end.current = null;
          giveUp?.();
        });
      },
      end: () => {
        end.current?.();
        end.current = null;
      },
    }),
    [store],
  );
}
