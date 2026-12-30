import { onTestFinished } from "vitest";

/**
 * Watches the page from now on for words that do not stay. `went` says whether
 * words were on it and are gone, also when they came and went between two
 * looks of the test: a sentence that is wrong for a moment is seen by a person,
 * and by no query of the finished page.
 */
export function watchWords(): { went: (words: string) => boolean } {
  const gone: string[] = [];
  const note = (records: readonly MutationRecord[]) => {
    for (const record of records) {
      if (record.oldValue !== null) gone.push(record.oldValue);
      for (const node of record.removedNodes) gone.push(node.textContent ?? "");
    }
  };
  const watch = new MutationObserver(note);
  watch.observe(document.body, {
    subtree: true,
    childList: true,
    characterData: true,
    characterDataOldValue: true,
  });
  onTestFinished(() => {
    watch.disconnect();
  });
  return {
    went: (words) => {
      note(watch.takeRecords());
      return gone.some((text) => text.includes(words));
    },
  };
}
