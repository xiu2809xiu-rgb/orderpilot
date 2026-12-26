// `pnpm db:markers`: writes the audit events of the migrations' markers, with
// no seed. The `migrate` image runs it right after `prisma migrate deploy`.
import { AppConfig } from "../../config/app-config.js";
import { ConfigError } from "../../config/config-error.js";
import {
  ENV_FILES,
  ROOT_ENV_FILE,
  loadEnvFiles,
} from "../../config/load-env-files.js";
import { runMarkers } from "./run-markers.js";

try {
  loadEnvFiles();
  const config = AppConfig.fromEnv(process.env, {
    createFile: ROOT_ENV_FILE,
    readFiles: ENV_FILES,
  });
  const written = await runMarkers(config);
  process.stdout.write(
    `migration markers: ${String(written)} migration changes recorded in the audit trail\n`,
  );
} catch (error) {
  if (error instanceof ConfigError) {
    process.stderr.write(`${error.message}\n`);
    process.exit(1);
  }
  throw error;
}
