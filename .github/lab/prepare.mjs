// One deliberate break for each variant of the resting page (#716).
import { readFileSync, writeFileSync } from "node:fs";
const BREAKS = {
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
  // It asks for what it was told of, with nobody there to see it.
  stillasks: [
    "apps/web/src/lib/live/live-refresher.ts",
    `if (!isHere()) return;`,
    `if (!isHere() && this.#stopped.signal.aborted) return;`,
  ],
  // It does not say that it has stopped.
  silent: [
    "apps/web/src/app/shell/LiveUpdates.tsx",
    `useSyncExternalStore(onPresence, isResting)`,
    `useSyncExternalStore(onPresence, () => isResting() && window.closed)`,
  ],
  // The return is noticed only by the next look of the clock, up to a minute later.
  twice: [
    "apps/web/src/lib/presence.ts",
    `  lastSign = Date.now();
  look();
}`,
    `  lastSign = Date.now();
}`,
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
