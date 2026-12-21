import { SPARK_QUESTION_MAX_LENGTH } from "@orderpilot/shared";
import { useCallback, useEffect, useState } from "react";
import { useSessionStore } from "@/stores/session";
import {
  keepLanguage,
  readLanguage,
  type DictationLanguageId,
} from "./dictationLanguage";
import { useDictationRule } from "./useDictationRule";
import { useSpeechInput } from "./useSpeechInput";

/**
 * Dictation for Spark's question: the server's rule, the person's language
 * and the speech hook put together, and ended when the panel closes, since
 * the panel's own state outlives its window.
 */
export function useSparkDictation(
  draft: string,
  setDraft: (text: string) => void,
  open: boolean,
) {
  const rule = useDictationRule();
  const person = useSessionStore((state) => state.session?.user.id);
  const [language, setLanguageState] = useState<DictationLanguageId>(() =>
    readLanguage(person),
  );
  // The language chosen and not yet followed by a press: the status region says it once.
  const [changedTo, setChangedTo] = useState<DictationLanguageId | null>(null);
  const dictation = useSpeechInput({
    draft,
    setDraft,
    browserService: rule.allowed,
    recheckService: rule.recheck,
    maxLength: SPARK_QUESTION_MAX_LENGTH,
    language,
    open,
  });
  const { cancel, press } = dictation;
  useEffect(() => {
    if (!open) cancel();
  }, [open, cancel]);
  // Another person on the same computer has their own language.
  useEffect(() => {
    setLanguageState(readLanguage(person));
    setChangedTo(null);
  }, [person]);
  const setLanguage = useCallback(
    (next: DictationLanguageId) => {
      // Locked while anything runs: a language never changes under a session.
      if (dictation.phase !== "idle") return;
      keepLanguage(person, next);
      setLanguageState(next);
      setChangedTo(next);
    },
    [dictation.phase, person],
  );
  const pressMic = useCallback(() => {
    setChangedTo(null);
    press();
  }, [press]);
  return { ...dictation, press: pressMic, language, setLanguage, changedTo };
}
