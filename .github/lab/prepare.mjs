// The branch as it is, with more origins allowed for the builds beside it.
import { writeFileSync } from "node:fs";
const plain = [8080, 8081, 8082].flatMap((port) => [
  `http://localhost:${port}`,
  `http://127.0.0.1:${port}`,
]);
const safe = [8441, 8442, 8443].map((port) => `https://localhost:${port}`);
if (!/^(static|web-|faults)/.test(process.argv[2] ?? "")) {
  writeFileSync(
    "docker-compose.override.yml",
    `services:\n  api:\n    environment:\n      CORS_ORIGINS: "${[...plain, ...safe].join(",")}"\n`,
  );
}
console.log("prepared", process.argv[2] ?? "");
