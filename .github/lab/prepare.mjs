// One deliberate break for each variant of the resting sweeps (#716).
import { readFileSync, writeFileSync } from "node:fs";
const note = "apps/api/src/auth/site-use.interceptor.ts";
const rhythm = "apps/api/src/queue/sweep-rhythm.ts";
const use = "apps/api/src/redis/site-use.ts";
const BREAKS = {
  // Nobody is ever noted, so the sweeps rest while people work.
  nonote: [
    note,
    `if (authOf(request)) this.use.note();`,
    `if (!request) this.use.note();`,
  ],
  // A health check or a stranger counts as somebody.
  anynote: [note, `if (authOf(request)) this.use.note();`, `this.use.note();`],
  // The sweeps look every minute, as they did.
  always: [
    rhythm,
    `return this.left > 0 || (await this.use.lately());`,
    `return this.left >= 0 || (await this.use.lately());`,
  ],
  // The note is written under another name than the one that is asked for.
  othername: [
    use,
    `this.redis.client.exists(KEY)`,
    "this.redis.client.exists(`${KEY}-x`)",
  ],
  // The note stays for ever.
  forever: [
    use,
    `.set(KEY, "1", "PX", IN_USE_MS)`,
    `.set(KEY, "1", "PX", IN_USE_MS * 100)`,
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
