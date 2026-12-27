// One deliberate break for each variant of the worker (P-15 step 3).
import { readFileSync, writeFileSync } from "node:fs";
const running = "apps/api/src/config/running-process.ts";
const BREAKS = {
  // The API runs the jobs whatever it is told.
  apikeeps: [
    running,
    `if (this.kind === "api") return this.config.apiRunsJobs;`,
    `if (this.kind === "api") return true;`,
  ],
  // The worker boots and does nothing, as it did until now.
  noworker: [running, `return this.kind === "worker";`, `return false;`],
  // Nobody wakes the delivery: the event waits for the sweep of the next minute.
  nowake: [
    "apps/api/src/events/event-wake-up.ts",
    `if (!this.config.events.deliveryEnabled) return;`,
    `if (this.config.events.deliveryEnabled) return;`,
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
