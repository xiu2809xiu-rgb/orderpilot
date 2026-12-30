import { notifyManager } from "@tanstack/react-query";

/** What is written into the cache reaches the page in a later task: this waits for it. */
export const onThePage = () =>
  new Promise<void>((resolve) => {
    notifyManager.schedule(resolve);
  });
