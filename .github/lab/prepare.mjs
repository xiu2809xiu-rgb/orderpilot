// One deliberate break for each variant: the second round of the resting page (#716).
import { readFileSync, writeFileSync } from "node:fs";
const BREAKS = {
  // As it was before the review: a network that comes back makes the page ask.
  reconnect: [
    "apps/web/src/lib/query.ts",
    `refetchOnReconnect: (query) => isHere() && !waitsToBeAsked(query),`,
    `refetchOnReconnect: (query) => !waitsToBeAsked(query),`,
  ],
  // The end of an availability is asked for with nobody there.
  expiry: [
    "apps/web/src/lib/useExpiryTimer.ts",
    `cancel = whenHere(() => {
          void run();
        });`,
    `void run();`,
  ],
  // The focus that a leaving notice hands to the page counts as a person.
  ownfocus: [
    "apps/web/src/lib/presence.ts",
    `  if (isOurOwn(event)) return;
`,
    ``,
  ],
  // The notice is gone as soon as the finger touches it.
  tap: [
    "apps/web/src/app/shell/useRestNotice.ts",
    `return shown;`,
    `return shown && resting;`,
  ],
  // The last word of the notice before is read out again.
  said: [
    "apps/web/src/app/shell/LiveUpdates.tsx",
    `if (notice) setSaid("");`,
    `if (notice === "changed") setSaid("");`,
  ],
  // Somebody who is back is not asked for: the page finds out later whose it is.
  catchup: [
    "apps/web/src/app/shell/useScheduledRefresh.ts",
    `if (isHere()) void apiClient.catchUp();`,
    `void isHere();`,
  ],
  // What failed at one hourly look is not due at the next.
  longest: [
    "apps/api/src/events/domain/delivery-policy.ts",
    `const LONGEST_WAIT_MS = 55 * MINUTE_MS;`,
    `const LONGEST_WAIT_MS = 60 * MINUTE_MS;`,
  ],
  // The library is not told that nobody is there, so what asks again and again goes on.
  nofocus: [
    "apps/web/src/lib/query.ts",
    `setFocused(isHere());`,
    `setFocused(document.visibilityState !== "hidden" || isHere());`,
  ],
  // A page renews its sign-in with nobody in front of it, as it did.
  stillrenews: [
    "apps/web/src/app/shell/useScheduledRefresh.ts",
    `if (isHere()) void renew();`,
    `if (isHere() || end > 0) void renew();`,
  ],
  // A page in front of nobody opens its stream again.
  stillconnects: [
    "apps/web/src/lib/live/live-connection.ts",
    `if (current || !isHere()) return;`,
    `if (current || (!isHere() && document.visibilityState === "hidden")) return;`,
  ],
  // It does not say that it has stopped.
  silent: [
    "apps/web/src/app/shell/useRestNotice.ts",
    `useSyncExternalStore(onPresence, isResting)`,
    `useSyncExternalStore(onPresence, () => isResting() && window.closed)`,
  ],
};
const variant = process.argv[2];
if (variant === "try") {
  for (const [name, [file, from]] of Object.entries(BREAKS)) {
    const n = readFileSync(file, "utf8").split(from).length - 1;
    console.log(n === 1 ? "ok  " : `${n} MATCHES`, name);
  }
} else if (BREAKS[variant]) {
  const [file, from, to] = BREAKS[variant];
  const text = readFileSync(file, "utf8");
  if (text.split(from).length !== 2)
    throw new Error(`${variant}: ${text.split(from).length - 1} matches`);
  writeFileSync(file, text.split(from).join(to));
  console.log("broken on purpose:", variant);
}
