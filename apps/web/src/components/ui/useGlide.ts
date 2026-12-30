import { useCallback, type Ref, type RefCallback } from "react";
import { deferredModule, whenIdle } from "@/lib/deferred";

// A chunk of its own: the side menu is in the entry bundle, and nothing glides
// before a person has picked something.
const glide = deferredModule(() => import("./glide"));

/** Gives the element to a ref, and returns what takes it back. */
function handOver<T>(ref: Ref<T> | undefined, element: T): () => void {
  if (typeof ref === "function") {
    const takeBack = ref(element);
    return () => {
      if (takeBack) takeBack();
      else ref(null);
    };
  }
  if (!ref) return () => undefined;
  ref.current = element;
  return () => {
    ref.current = null;
  };
}

/**
 * A ref for a strip of tabs or links: the highlight of the current entry then
 * glides to the one a person picks (glide.ts). `attribute` and `value` are what
 * marks the current entry. `also` is a ref of the caller's own for the same
 * element.
 */
export function useGlide<T extends HTMLElement>(
  attribute: string,
  value: string,
  also?: Ref<T>,
): RefCallback<T> {
  return useCallback(
    (strip: T | null) => {
      if (!strip) return;
      const takeBack = handOver(also, strip);
      let end: (() => void) | undefined;
      let gone = false;
      const cancel = whenIdle(() => {
        glide.load().then(
          ({ watchGlide }) => {
            if (!gone) end = watchGlide(strip, attribute, value);
          },
          // Without it the highlight changes its place at once, as it did before.
          () => undefined,
        );
      });
      return () => {
        gone = true;
        cancel();
        end?.();
        takeBack();
      };
    },
    [attribute, value, also],
  );
}
