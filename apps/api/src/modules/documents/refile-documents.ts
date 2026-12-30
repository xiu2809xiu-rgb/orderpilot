// `pnpm documents:refile`: rebuilds the filing of every live document. Safe to
// run again: a filing that is already right is not written. The migration that
// made the filing tables filled what plain SQL can, and this fills the rest.
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "../../app.module.js";
import { nestOptions } from "../../bootstrap/nest-options.js";
import { AppConfig } from "../../config/app-config.js";
import { ConfigError } from "../../config/config-error.js";
import {
  ENV_FILES,
  ROOT_ENV_FILE,
  loadEnvFiles,
} from "../../config/load-env-files.js";
import { DocumentFilingService } from "./document-filing.service.js";
import { REFILE_PAGE_SIZE, refileAll } from "./refile-documents.runner.js";

let code = 0;
try {
  loadEnvFiles();
  const config = AppConfig.fromEnv(process.env, {
    createFile: ROOT_ENV_FILE,
    readFiles: ENV_FILES,
  });
  const app = await NestFactory.createApplicationContext(
    AppModule.register(config, "script"),
    nestOptions({ logger: false, abortOnError: false }),
  );
  try {
    const filing = app.get(DocumentFilingService);
    const report = await refileAll(
      (afterId, size) => filing.rebuildPage(afterId, size),
      REFILE_PAGE_SIZE,
    );
    process.stdout.write(
      `Refiled ${String(report.scanned)} documents in ${String(report.pages)} pages: ${String(report.written)} filings written.\n`,
    );
  } finally {
    await app.close();
  }
} catch (error) {
  // Only a config message (which names the file to create) or an error name:
  // anything else could carry a connection string.
  const reason =
    error instanceof ConfigError
      ? error.message
      : error instanceof Error
        ? error.name
        : "unknown error";
  process.stderr.write(`The refile could not run. ${reason}\n`);
  code = 1;
}
// An explicit exit: a failure after a pool or Redis connection opened could
// otherwise leave the process alive.
process.exit(code);
