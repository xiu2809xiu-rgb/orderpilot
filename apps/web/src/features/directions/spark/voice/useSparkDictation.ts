import { SPARK_QUESTION_MAX_LENGTH } from "@orderpilot/shared";
import { useEffect } from "react";
import { useDictationRule } from "./useDictationRule";
import { useSpeechInput } from "./useSpeechInput";

/**
 * Dictation for Spark's question: the server's rule and the speech hook put
 * together, and ended when the panel closes, since the panel's own state
 * outlives its window.
 */
export function useSparkDictation(
  draft: string,
  setDraft: (text: string) => void,
  open: boolean,
) {
  const rule = useDictationRule();
  const dictation = useSpeechInput({
    draft,
    setDraft,
    browserService: rule.allowed,
    recheckService: rule.recheck,
    maxLength: SPARK_QUESTION_MAX_LENGTH,
  });
  const { cancel } = dictation;
  useEffect(() => {
    if (!open) cancel();
  }, [open, cancel]);
  return dictation;
}
