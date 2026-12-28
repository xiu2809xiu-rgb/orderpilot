import { Dialog } from "radix-ui";
import { useCallback, useRef, useState, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { tokenSpring } from "@/components/kit/spring";
import { hasPermission, useSessionStore } from "@/stores/session";
import { SparkEmpty } from "./SparkEmpty";
import { SparkHead } from "./SparkHead";
import { SparkPrompt } from "./SparkPrompt";
import { SparkRecent } from "./SparkRecent";
import { SparkThread } from "./SparkThread";
import { SparkNavigationProvider } from "./sparkNavigation";
import { useFollowedLink } from "./useFollowedLink";
import { SPARK_BUTTON_ID, SPARK_PANEL_ID } from "./sparkIds";
import { focusInput, focusPage, letTabLeave } from "./sparkFocus";
import { useAnnouncement } from "./useAnnouncement";
import { useSparkChat } from "./useSparkChat";
import { usePanelPlace } from "./usePanelPlace";
import { DictationControls } from "./voice/DictationControls";
import { DictationNotice } from "./voice/DictationNotice";
import { DictationStatus } from "./voice/DictationStatus";
import { useSparkDictation } from "./voice/useSparkDictation";
import "./spark.css";

/** The shell owns whether the panel is open (app/shell/sparkPanel.tsx). */
interface SparkPanelProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Spark: the assistant panel, opened from the top bar or with Ctrl and a full
 * stop, over any screen. It is not modal: the page behind stays readable and
 * usable, Tab leaves it, and Escape, the close button or the Spark button put
 * it away and give focus back to that button. It stands under the top bar, so
 * the bar stays in reach (usePanelPlace.ts). The questions go to the API, which
 * answers through the AI gateway, and every answer says who wrote it. The panel
 * is a column with three parts, the head, the thread (the only part that
 * scrolls) and the input, which stays at the foot however long the conversation
 * grows. Like a window on Windows it can be maximised and restored; it keeps
 * that size, and what was typed and not sent, when it is closed and opened
 * again. A question can be dictated (voice/): the words go into the input and
 * nothing is sent until the person presses Enter or Send.
 */
export default function SparkPanel({ open, onOpenChange }: SparkPanelProps) {
  // Both word files before the first drawing: one asked for later would hide the open panel until it came.
  const { t } = useTranslation(["directions-spark", "components"]);
  const canReadOrders = useSessionStore((state) =>
    hasPermission(state.session, "orders.read"),
  );
  const { turns, busy, announced, send, retry, stop, reset, show } =
    useSparkChat();
  const [maximised, setMaximised] = useState(false);
  const [draft, setDraft] = useState("");
  const scroller = useRef<HTMLDivElement>(null);
  const empty = turns.length === 0;
  const saying = useAnnouncement(turns, announced);
  // CSS cannot work a spring out, so the page's own one goes in as a curve and a time.
  const [spring] = useState(tokenSpring);
  usePanelPlace();
  const dictation = useSparkDictation(draft, setDraft, open);
  const cancelDictation = dictation.cancel;
  const languageGloss = t(
    `input.dictation.language.gloss.${dictation.language}`,
  );
  const close = useCallback(() => {
    cancelDictation();
    onOpenChange(false);
  }, [cancelDictation, onOpenChange]);
  const { navigated, stayWithPage } = useFollowedLink(setMaximised, close);

  // A question sent from a suggestion ends with its button gone, so focus is
  // put back in the input every time: it stays there while the answer comes.
  const ask = useCallback(
    (question: string) => {
      cancelDictation();
      send(question);
      focusInput();
    },
    [send, cancelDictation],
  );
  // Stop turns into a disabled Send in the same button, so a keyboard user
  // who pressed it would be left on a disabled control: focus goes to the input.
  const halt = useCallback(() => {
    stop();
    focusInput();
  }, [stop]);
  const startAnew = () => {
    cancelDictation();
    reset();
    setDraft("");
    focusInput();
  };
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange} modal={false}>
      <Dialog.Portal>
        <Dialog.Content
          id={SPARK_PANEL_ID}
          ref={letTabLeave}
          className="spark-panel"
          style={
            {
              "--spark-ease": spring.css,
              "--spark-ms": `${String(spring.ms)}ms`,
            } as CSSProperties
          }
          data-spark-panel=""
          data-maximised={maximised}
          // Escape ends dictation, or the notice, first; the next one closes the panel.
          onEscapeKeyDown={(event) => {
            if (!dictation.active) return;
            event.preventDefault();
            dictation.stop();
          }}
          // The page stays usable beside the panel: a click on it does not close Spark.
          onInteractOutside={(event) => {
            event.preventDefault();
          }}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            focusInput();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            // Closed by a followed link on a phone: the page is where the person is going.
            if (stayWithPage()) focusPage();
            else document.getElementById(SPARK_BUTTON_ID)?.focus();
          }}
        >
          <SparkNavigationProvider value={navigated}>
            <SparkHead
              state={busy ? "thinking" : "idle"}
              maximised={maximised}
              onNew={empty ? null : startAnew}
              onToggleMaximised={() => {
                setMaximised((value) => !value);
              }}
              onClose={close}
            />
            <div
              ref={scroller}
              className="spark-measure spark-scroll min-h-0 flex-1 overflow-y-auto px-5"
            >
              {empty ? (
                <div className="flex flex-col gap-7">
                  <SparkEmpty canReadOrders={canReadOrders} onAsk={ask} />
                  <SparkRecent onOpen={show} />
                </div>
              ) : (
                <SparkThread
                  turns={turns}
                  scroller={scroller}
                  onRetry={retry}
                />
              )}
            </div>
            <div className="spark-measure flex shrink-0 flex-col gap-2 px-5 pt-1 pb-4">
              {dictation.phase === "choosing" ? (
                <DictationNotice
                  offers={dictation.offers}
                  language={languageGloss}
                  onChoose={dictation.choose}
                />
              ) : null}
              <DictationStatus
                dictation={dictation}
                language={languageGloss}
                languageChanged={dictation.changedTo !== null}
              />
              <SparkPrompt
                draft={draft}
                onDraft={(text) => {
                  // The person's own typing wins over a dictation that is running.
                  dictation.noteEdit(text);
                  setDraft(text);
                }}
                busy={busy}
                onStop={halt}
                onSend={ask}
                beforeSend={
                  dictation.phase === "off" ? null : (
                    <DictationControls
                      dictation={dictation}
                      languageName={languageGloss}
                    />
                  )
                }
              />
              <p className="fs-12 text-muted-foreground">{t("note")}</p>
              {/* The one place an arriving answer is said aloud, once: the thread itself is not live. */}
              <p role="status" className="sr-only">
                {saying}
              </p>
            </div>
          </SparkNavigationProvider>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
