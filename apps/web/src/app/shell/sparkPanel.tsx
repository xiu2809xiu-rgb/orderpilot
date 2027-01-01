import {
  Suspense,
  createContext,
  lazy,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { usePrepareOrbAhead } from "@/features/directions/spark/orb/prepareAhead";
import { whenThePageIsThere } from "@/lib/pageWait";
import { useSessionStore } from "@/stores/session";
import { useSparkEntry } from "./demoParts";
import { matchesShortcut, shortcut } from "./shortcutRegistry";

interface SparkControl {
  open: boolean;
  setOpen: (open: boolean) => void;
  /** Whether this session has the Spark panel. */
  available: boolean;
}

const SparkContext = createContext<SparkControl>({
  open: false,
  setOpen: () => undefined,
  available: false,
});

/** Opens and closes the Spark panel, from the top bar or a page. */
export function useSparkPanel(): SparkControl {
  return useContext(SparkContext);
}

// The panel, its answers and the orb are a chunk of their own: nothing of
// Spark is downloaded until a person opens it.
const SparkPanel = lazy(() => import("@/features/directions/spark/SparkPanel"));

/** Ctrl and a full stop (Command on a Mac): not taken by Ctrl K, `/`, N or the browser. */
function isSparkKey(event: KeyboardEvent): boolean {
  return matchesShortcut(shortcut("spark"), event);
}

/**
 * Owns whether Spark is open, and mounts the panel only after it has been
 * opened once, so its code and the orb cost nothing until a person asks for
 * them. After that the panel stays mounted (closed), so the conversation is
 * still there when it is opened again. It is keyed by the signed-in person:
 * after a role switch the next person starts with an empty conversation, not
 * with the answers the last one was given. The shortcut works on every page.
 * The orb's graphics program is prepared ahead once the first page is there and
 * the browser is idle, so the first open does not wait for it. Whoever opens
 * Spark before that gets it with the panel.
 */
export function SparkPanelProvider({ children }: { children: ReactNode }) {
  const available = useSparkEntry();
  const person = useSessionStore((state) => state.session?.user.id);
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [pageIsThere, setPageIsThere] = useState(false);
  useEffect(
    () =>
      whenThePageIsThere(() => {
        setPageIsThere(true);
      }),
    [],
  );
  usePrepareOrbAhead(available && pageIsThere);
  const change = useCallback((next: boolean) => {
    if (next) setLoaded(true);
    setOpen(next);
  }, []);

  useEffect(() => {
    if (!available) return;
    const onKey = (event: KeyboardEvent) => {
      if (!isSparkKey(event)) return;
      event.preventDefault();
      setLoaded(true);
      setOpen((value) => !value);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, [available]);

  const value = useMemo(
    () => ({ open, setOpen: change, available }),
    [open, change, available],
  );
  return (
    <SparkContext value={value}>
      {children}
      {loaded && available ? (
        <Suspense fallback={null}>
          <SparkPanel key={person} open={open} onOpenChange={change} />
        </Suspense>
      ) : null}
    </SparkContext>
  );
}
