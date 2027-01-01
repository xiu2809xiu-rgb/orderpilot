import { useCallback, useEffect, useLayoutEffect, useRef } from "react";

/**
 * Gives focus back when a panel closes. What it returns is called as the person
 * closes the panel; one that goes for another reason moves no focus.
 */
export function useReturnFocus(
  open: boolean,
  target: () => HTMLElement | null,
): () => void {
  const latest = useRef(target);
  useLayoutEffect(() => {
    latest.current = target;
  });
  const wanted = useRef(false);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !open && wanted.current) latest.current()?.focus();
    wanted.current = false;
    wasOpen.current = open;
  }, [open]);
  return useCallback(() => {
    wanted.current = true;
  }, []);
}
