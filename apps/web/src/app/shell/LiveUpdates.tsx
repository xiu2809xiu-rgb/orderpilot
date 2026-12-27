import { Pause, RefreshCw, X } from "lucide-react";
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
import { cn } from "@/lib/utils";
import { keepInSight } from "./keepInSight";
import { useRestNotice } from "./useRestNotice";

/**
 * The notice floats over the foot of the page and takes no room in it: a page
 * that moved at this moment would move a button away under a press. Not over
 * its top, where the bars with Save and Approve stay while the page scrolls.
 * Only a control that has the focus is brought out from behind it. When it
 * leaves with the focus inside, the focus goes to the page.
 */
function Floating({
  name,
  wide = false,
  children,
}: {
  name: string;
  wide?: boolean;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = box.current;
    if (element) keepInSight(element);
    return () => {
      if (element?.contains(document.activeElement)) {
        document.getElementById("main")?.focus();
      }
    };
  }, []);
  return (
    <div
      ref={box}
      data-testid={name}
      className={cn(
        "pointer-events-auto flex max-w-full items-center justify-end gap-s1 rounded-lg border bg-popover py-1 pr-1 pl-s2 text-sm text-popover-foreground shadow-md duration-200 animate-in fade-in-0 slide-in-from-bottom-1 motion-reduce:animate-none",
        // On a phone its two buttons would leave the words a narrow column.
        wide && "flex-wrap",
      )}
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
 * who ask for the new answer. A page that nobody has used for half an hour
 * stops asking, and says that too: it may be in sight on a second screen.
 */
export function LiveUpdates({ onShown }: LiveUpdatesProps) {
  const { t } = useTranslation();
  const held = useLiveUpdates();
  const latest = useSyncExternalStore(held.subscribe, held.latest);
  const rests = useRestNotice();
  const [closed, setClosed] = useState(0);
  const [asking, setAsking] = useState(false);
  const [said, setSaid] = useState("");
  const open = latest !== 0 && latest !== closed;
  const notice = rests ? "rests" : open ? "changed" : null;
  const [noticeBefore, setNoticeBefore] = useState(notice);
  if (notice !== noticeBefore) {
    setNoticeBefore(notice);
    // A notice begins with nothing of the one before it: not its question, and
    // not its last word, which would be read out again when this one closes.
    setAsking(false);
    if (notice) setSaid("");
  }

  function show(sure: boolean) {
    if (!sure && anyFormDirty()) {
      setAsking(true);
      return;
    }
    setSaid(t("shell.changed.shown"));
    // First, or a form would bring back what was typed against the old record.
    discardUnsaved();
    held.showAll();
    onShown();
  }

  const words = asking ? t("shell.changed.unsaved") : t("shell.changed.text");
  return (
    <div
      className="dx-changed relative z-30 h-0"
      data-open={open ? (asking ? "asking" : "saying") : undefined}
    >
      <div className="pointer-events-none absolute inset-x-s2 bottom-s1 flex justify-center sm:inset-x-s3 sm:justify-start">
        {/* A live region without a role, like the toasts': it never clashes with a page's own status. */}
        <p aria-live="polite" className="sr-only">
          {rests
            ? t("shell.resting")
            : open
              ? `${words} ${t("shell.changed.where")}`
              : said}
        </p>
        {rests ? (
          <Floating key="rests" name="page-rests">
            <div className="flex min-w-0 items-center gap-s1 py-1.5 pr-s1">
              <Pause
                className="size-4 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
              <p className="min-w-0">{t("shell.resting")}</p>
            </div>
          </Floating>
        ) : open ? (
          <Floating key="changed" name="page-changed" wide={asking}>
            <div className="flex min-w-0 items-center gap-s1">
              <RefreshCw
                className="size-4 shrink-0 text-primary"
                aria-hidden="true"
              />
              <p className="min-w-0">{words}</p>
            </div>
            <div className="flex shrink-0 items-center gap-s1">
              <Button
                size="sm"
                variant="outline"
                className="pointer-coarse:h-11"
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
                  className="pointer-coarse:h-11"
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
                  className="size-8 pointer-coarse:size-11"
                  aria-label={t("shell.changed.close")}
                  onClick={() => {
                    setClosed(latest);
                  }}
                >
                  <X className="size-4" aria-hidden="true" />
                </Button>
              )}
            </div>
          </Floating>
        ) : null}
      </div>
    </div>
  );
}
