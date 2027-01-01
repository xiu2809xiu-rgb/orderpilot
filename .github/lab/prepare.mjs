// The apps with one fault each, before their images are built. Every other variant stays as it is.
import { execFileSync } from "node:child_process";
execFileSync(process.execPath, ["breaks.mjs", "app", process.argv[2] ?? ""], {
  stdio: "inherit",
});
