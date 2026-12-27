import { useEffect, useState, useSyncExternalStore } from "react";
import { isResting, onPresence } from "@/lib/presence";

/**
 * How long a page goes on saying that it rested once somebody is back. The tap
 * on the notice that brought them back is over by then. Without it that tap
 * would press what lies under the notice.
 */
export const TAP_MS = 700;

/** Whether the page says that it stopped updating because nobody uses it. */
export function useRestNotice(): boolean {
  const resting = useSyncExternalStore(onPresence, isResting);
  const [shown, setShown] = useState(resting);
  if (resting && !shown) setShown(true);
  useEffect(() => {
    if (resting || !shown) return;
    const timer = setTimeout(() => {
      setShown(false);
    }, TAP_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [resting, shown]);
  return shown;
}
