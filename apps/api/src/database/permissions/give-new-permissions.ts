// Gives the roles the default permissions they lack, which is the one step of the
// seed that a release needs. The live server's `migrate` runs it after the migrations.
import { AppConfig } from "../../config/app-config.js";
import { ConfigError } from "../../config/config-error.js";
import {
  ENV_FILES,
  ROOT_ENV_FILE,
  loadEnvFiles,
} from "../../config/load-env-files.js";
import { runNewPermissions } from "./run-new-permissions.js";

try {
  loadEnvFiles();
  const config = AppConfig.fromEnv(process.env, {
    createFile: ROOT_ENV_FILE,
    readFiles: ENV_FILES,
  });
  process.stdout.write(`permissions: ${await runNewPermissions(config)}\n`);
} catch (error) {
  if (error instanceof ConfigError) {
    process.stderr.write(`${error.message}\n`);
    process.exit(1);
  }
  throw error;
}
