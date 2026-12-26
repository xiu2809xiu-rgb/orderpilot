import { RefreshCw, X } from "lucide-react";
import {
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { anyFormDirty, discardUnsaved } from "@/lib/dirty-forms";
import { useLiveUpdates } from "@/lib/live/useLiveUpdates";

/**
 * The notice floats over the top of the page and takes no room in it: a page
 * that moved down at this moment would move a button away under a press. When
 * it leaves with the focus inside, the focus goes to the page.
 */
function Floating({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = box.current;
    return () => {
      if (element?.contains(document.activeElement)) {
        document.getElementById("main")?.focus();
      }
    };
  }, []);
  return (
    <div
      ref={box}
      data-testid="page-changed"
      className="pointer-events-auto flex max-w-full items-center gap-s1 rounded-lg border bg-popover py-1 pr-1 pl-s2 text-sm text-popover-foreground shadow-md duration-200 animate-in fade-in-0 slide-in-from-top-1 motion-reduce:animate-none"
    >
      {children}
    </div>
  );
}

export interface LiveUpdatesProps {
  /**
   * The person asked for the latest, and it is there. The page is drawn anew
   * then: a form copies its record when it opens, and never again.
   */
  readonly onShown: () => void;
}

/**
 * Live updates for the shell (P-15): keeps the open page up to date while a
 * person is signed in, and says so when a page about one record has changed.
 * Such a page never changes under somebody who is reading it, so it is they
 * who ask for the new answer.
 */
export function LiveUpdates({ onShown }: LiveUpdatesProps) {
  const { t } = useTranslation();
  const held = useLiveUpdates();
  const latest = useSyncExternalStore(held.subscribe, held.latest);
  const [closed, setClosed] = useState(0);
  const [asking, setAsking] = useState(false);
  const [said, setSaid] = useState("");
  const open = latest !== 0 && latest !== closed;
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    // A notice begins with nothing of the one before it: not its question, and
    // not its last word, which would be read out again when this one closes.
    setAsking(false);
    if (open) setSaid("");
  }

  function show(sure: boolean) {
    if (!sure && anyFormDirty()) {
      setAsking(true);
      return;
    }
    setAsking(false);
    setSaid(t("shell.changed.shown"));
    // First, or a form would bring back what was typed against the old record.
    discardUnsaved();
    held.showAll();
    onShown();
  }

  const words = asking ? t("shell.changed.unsaved") : t("shell.changed.text");
  return (
    <div className="relative z-30 h-0">
      <div className="pointer-events-none absolute inset-x-s2 top-s1 flex justify-center">
        {/* A live region without a role, like the toasts': it never clashes with a page's own status. */}
        <p aria-live="polite" className="sr-only">
          {open ? `${words} ${t("shell.changed.where")}` : said}
        </p>
        {open ? (
          <Floating>
            <RefreshCw
              className="size-4 shrink-0 text-primary"
              aria-hidden="true"
            />
            <p className="min-w-0">{words}</p>
            <Button
              size="sm"
              variant="outline"
              className="shrink-0 pointer-coarse:h-11"
              onClick={() => {
                show(asking);
              }}
            >
              {t(asking ? "shell.changed.anyway" : "shell.changed.show")}
            </Button>
            {asking ? (
              <Button
                size="sm"
                variant="ghost"
                className="shrink-0 pointer-coarse:h-11"
                onClick={() => {
                  setAsking(false);
                }}
              >
                {t("shell.changed.keep")}
              </Button>
            ) : (
              <Button
                variant="ghost"
                size="icon"
                className="size-8 shrink-0 pointer-coarse:size-11"
                aria-label={t("shell.changed.close")}
                onClick={() => {
                  setClosed(latest);
                }}
              >
                <X className="size-4" aria-hidden="true" />
              </Button>
            )}
          </Floating>
        ) : null}
      </div>
    </div>
  );
}
