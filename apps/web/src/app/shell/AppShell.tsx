import {
  Suspense,
  lazy,
  useEffect,
  useRef,
  useState,
  type ComponentType,
} from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router";
// Direct paths, never the "@/components/common" barrel: the barrel would put
// every common component in the entry chunk (docs/architecture/patterns.md).
import { Toaster } from "@/components/common/Toaster";
import { melt } from "@/components/ui/placeholderRef";
import { featureNamespaces } from "@/features/nav";
import { prefetch, untilItArrives, whenIdle } from "@/lib/deferred";
import { loadRecordTabs } from "@/lib/loadRecordTabs";
import { afterThePage } from "@/lib/pageWait";
import { DemoMark } from "./DemoMark";
import type { LiveUpdatesProps } from "./LiveUpdates";
import { CrumbProvider } from "./pageCrumb";
import { PageRegion } from "./PageRegion";
import { PageWipe } from "./PageWipe";
import { useGlobalShortcuts } from "./shortcuts";
import { SidePanel } from "./SidePanel";
import { SparkPanelProvider } from "./sparkPanel";
import { Topbar } from "./Topbar";
import { usePageArrival } from "./usePageArrival";
import { matchesShortcut, shortcut } from "./shortcutRegistry";
import { usePanelCollapsed } from "./usePanelCollapsed";
import { useScheduledRefresh } from "./useScheduledRefresh";
import { useScrollerStop } from "./useScrollerStop";
import { useTakenOver } from "./useTakenOver";
import "./shell.css";

// The palette (and cmdk) and the session-ended dialog stay out of the entry
// chunk. They are fetched once the first page is there and the browser is idle,
// so Control K and an ended session do not wait for the network. Before that
// they are fetched at the moment they are needed.
const loadPalette = () => import("./CommandPalette");
const CommandPalette = lazy(async () => ({
  default: (await loadPalette()).CommandPalette,
}));
const loadSessionEnded = () => import("../SessionEndedDialog");

// The open-records strip and the code that keeps it in step with the page are a chunk
// of their own, so the entry bundle does not carry them. The download starts when the
// shell first renders, not when the browser is idle: a person who reloads with tabs open
// should see them at once. Until it arrives the strip shows nothing, and a record click
// asks for the same chunk through `loadRecordTabs`, so it is fetched only once.
const RecordTabs = lazy(async () => ({
  default: (await loadRecordTabs()).RecordTabs,
}));

// Live updates (P-15): the stream from the server, what it brings up to date and the
// notice of a changed page. A chunk of its own, asked for once the browser is idle. The
// site works without it, so a chunk that does not arrive leaves nothing behind. No list
// follows what others do without it, though, so it is asked for again.
const LiveUpdates = lazy<ComponentType<LiveUpdatesProps>>(async () => ({
  default: (await untilItArrives(() => import("./LiveUpdates"))).LiveUpdates,
}));

// Usage analytics (G-1): the consent banner and the page-view recorder. A separate
// chunk, so the entry bundle does not grow.
const AnalyticsRoot = lazy(() => import("@/features/monitoring/AnalyticsRoot"));

/** Control K or Command K, from anywhere in the shell. */
function usePaletteShortcut(toggle: () => void) {
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (matchesShortcut(shortcut("palette"), event)) {
        event.preventDefault();
        toggle();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [toggle]);
}

/**
 * The page scrolls inside `main`, which stays while the page changes. Without
 * this a new page would open as far down as the last one was left.
 */
function useScrollToTopOnNewPage() {
  const { pathname } = useLocation();
  const main = useRef<HTMLElement>(null);
  useEffect(() => {
    // jsdom has no scrollTo on elements.
    if (main.current && "scrollTo" in main.current) {
      main.current.scrollTo({ top: 0 });
    }
  }, [pathname]);
  return main;
}

/**
 * The frame around every signed-in page: the side panel and the top bar float
 * as glass and stand still, and only the page between them scrolls.
 */
export function AppShell() {
  // Loads every area's text once, so the menu and the palette can name them.
  useTranslation(["common", "components", ...featureNamespaces]);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteUsed, setPaletteUsed] = useState(false);
  const [dock, setDock] = useState<HTMLElement | null>(null);
  const [live, setLive] = useState(false);
  const [drawing, setDrawing] = useState(0);
  const [collapsed, toggleCollapsed] = usePanelCollapsed();
  const main = useScrollToTopOnNewPage();
  const announcement = usePageArrival(main);
  useScrollerStop(main);
  useScheduledRefresh();
  const drawAnew = () => {
    setDrawing((number) => number + 1);
  };
  useTakenOver(drawAnew);
  // A control that had the focus is gone with the page that was drawn before.
  useEffect(() => {
    if (drawing > 0 && document.activeElement === document.body) {
      main.current?.focus({ preventScroll: true });
    }
  }, [drawing, main]);
  useGlobalShortcuts();
  useEffect(
    () =>
      whenIdle(() => {
        prefetch(melt);
        setLive(true);
      }),
    [],
  );
  useEffect(
    () =>
      afterThePage(() => {
        void loadPalette().catch(() => undefined);
        void loadSessionEnded().catch(() => undefined);
      }),
    [],
  );
  usePaletteShortcut(() => {
    setPaletteUsed(true);
    setPaletteOpen((open) => !open);
  });

  return (
    <SparkPanelProvider>
      <CrumbProvider>
        <div className="dx-shell flex h-dvh">
          <aside
            className="dx-side dx-side-box hidden shrink-0 md:block"
            data-collapsed={collapsed}
          >
            <SidePanel collapsed={collapsed} />
          </aside>
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <Topbar
              collapsed={collapsed}
              onToggleCollapsed={toggleCollapsed}
              onOpenPalette={() => {
                setPaletteUsed(true);
                setPaletteOpen(true);
              }}
            />
            <Suspense fallback={null}>
              <RecordTabs />
            </Suspense>
            {/* tabIndex stays -1 here: useScrollerStop writes the real value, and React never writes this one back. */}
            <main
              ref={main}
              id="main"
              tabIndex={-1}
              className="dx-main min-h-0 flex-1 overflow-y-auto outline-none"
            >
              <PageRegion drawing={drawing} />
              <DemoMark />
            </main>
            {/* Right after `main`: shell.css makes room at its foot while the notice is open. */}
            <Suspense fallback={null}>
              {live ? <LiveUpdates onShown={drawAnew} /> : null}
            </Suspense>
            <div
              role="status"
              aria-live="polite"
              data-testid="page-announcer"
              className="sr-only"
            >
              {announcement}
            </div>
            <div ref={setDock} data-testid="consent-dock" className="dx-dock" />
          </div>
        </div>
      </CrumbProvider>
      {paletteUsed ? (
        <Suspense fallback={null}>
          <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
        </Suspense>
      ) : null}
      <Toaster />
      {/* Behind everything: on a page change its name glides across the ground. */}
      <PageWipe />
      <Suspense fallback={null}>
        <AnalyticsRoot dock={dock} />
      </Suspense>
    </SparkPanelProvider>
  );
}
