import { useCallback, useEffect, useRef } from "react";
import { askAvailability } from "./dictationDevice";
import { languageTag, type DictationLanguageId } from "./dictationLanguage";
import { speechConstructor, type Availability } from "./speech";

/**
 * What the browser says about recognising each language on the computer.
 * For a person who has dictated in this browser before (`warm`) it is asked
 * when the panel opens (and when the language changes), so that a press has
 * nothing of ours to wait for. For anyone else the first press asks. The call
 * is not made at open for everyone because it crashes the page in some
 * browsers (the Chromium headless shell); a person who has dictated here has
 * already shown that their browser answers it. An answer is kept only while it
 * can be trusted:
 * - it is written when a set-up has just succeeded;
 * - it is dropped when a session fails, when the device fails, and whenever
 *   the tab becomes visible again (a pack may have been added or evicted);
 * - a check that itself failed is not kept, so the press asks again.
 * A press while the check runs waits for that same check: no second call.
 */
export function useDeviceReadiness(
  open: boolean,
  language: DictationLanguageId,
  warm: boolean,
) {
  const known = useRef(new Map<DictationLanguageId, Availability>());
  const asking = useRef(new Map<DictationLanguageId, Promise<Availability>>());
  const generation = useRef(0);

  const check = useCallback(
    (id: DictationLanguageId): Promise<Availability> => {
      const kept = known.current.get(id);
      if (kept !== undefined) return Promise.resolve(kept);
      const pending = asking.current.get(id);
      if (pending !== undefined) return pending;
      const recogniser = speechConstructor();
      if (recogniser === null) return Promise.resolve("unavailable");
      const mine = generation.current;
      const asked = askAvailability(recogniser, languageTag(id)).then(
        (answer) => {
          if (asking.current.get(id) === asked) asking.current.delete(id);
          // An answer that began before a drop is not the answer now.
          if (answer !== null && mine === generation.current) {
            known.current.set(id, answer);
          }
          return answer ?? "unavailable";
        },
      );
      asking.current.set(id, asked);
      return asked;
    },
    [],
  );

  const remember = useCallback(
    (id: DictationLanguageId, answer: Availability) => {
      known.current.set(id, answer);
    },
    [],
  );

  const drop = useCallback((id?: DictationLanguageId) => {
    generation.current += 1;
    asking.current.clear();
    if (id === undefined) known.current.clear();
    else known.current.delete(id);
  }, []);

  useEffect(() => {
    if (open && warm) void check(language);
  }, [open, warm, language, check]);

  useEffect(() => {
    const onVisible = () => {
      if (document.hidden) return;
      drop();
      if (open && warm) void check(language);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [open, warm, language, check, drop]);

  return { check, remember, drop };
}
