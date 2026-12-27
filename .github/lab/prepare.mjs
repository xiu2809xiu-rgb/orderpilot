// One deliberate break for each variant: the two faults that no test had noticed (#716).
import { readFileSync, writeFileSync } from "node:fs";
const BREAKS = {
  // What waits for somebody runs as soon as it is noticed that they have left.
  guard: [
    "apps/web/src/lib/presence.ts",
    `    if (!isHere()) return;
    stop();`,
    `    stop();`,
  ],
  // The page finds out whose it is when they leave, not when they are back.
  round: [
    "apps/web/src/app/shell/useScheduledRefresh.ts",
    `if (isHere()) void apiClient.catchUp();`,
    `if (!isHere()) void apiClient.catchUp();`,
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
