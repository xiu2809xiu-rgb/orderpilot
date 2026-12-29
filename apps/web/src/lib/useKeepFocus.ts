import {
  useLayoutEffect,
  useRef,
  type FocusEvent,
  type RefObject,
} from "react";

/**
 * Where the keyboard goes when the button it stands on leaves the page. Left to
 * the browser it falls to the top of the page, and a step that ends takes its
 * own buttons with it. Put what this returns on the part whose buttons may go:
 * `to` takes the focus once the component that calls this has drawn them away.
 */
export function useKeepFocus(to: RefObject<HTMLElement | null>) {
  const on = useRef<Element | null>(null);
  useLayoutEffect(() => {
    if (on.current === null || on.current.isConnected) return;
    on.current = null;
    // Not when something else has taken it meanwhile.
    if (document.activeElement === document.body) {
      to.current?.focus({ preventScroll: true });
    }
  });
  return {
    onFocus: (event: FocusEvent<HTMLElement>) => {
      // A dialog opened from here is drawn elsewhere, and sees to its own focus.
      on.current = event.currentTarget.contains(event.target)
        ? event.target
        : null;
    },
    // React does not hear the blur of what it takes away itself, so this is a
    // person who went elsewhere.
    onBlur: () => {
      on.current = null;
    },
  };
}
