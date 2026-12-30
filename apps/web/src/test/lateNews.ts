import { defaultScheduler, notifyManager } from "@tanstack/react-query";
import { onTestFinished } from "vitest";

/**
 * For the rest of the test, what is written into the cache takes 20 ms to reach
 * the page. It always takes a task more (`onThePage`), and which of the two is
 * drawn first is chance. Now a part that does not wait for the page is always
 * seen to draw too early.
 */
export function lateNews(): void {
  notifyManager.setScheduler((callback) => {
    setTimeout(callback, 20);
  });
  onTestFinished(() => {
    notifyManager.setScheduler(defaultScheduler);
  });
}
