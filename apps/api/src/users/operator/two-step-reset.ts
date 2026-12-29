// `pnpm --filter @orderpilot/api two-step:reset -- <email>`: clears one
// account's two-step and ends its sessions. Run by an operator on the server.
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { nestOptions } from "../../bootstrap/nest-options.js";
import { AuditService } from "../../audit/audit.service.js";
import { AppModule } from "../../app.module.js";
import { AppConfig } from "../../config/app-config.js";
import { ConfigError } from "../../config/config-error.js";
import {
  ENV_FILES,
  ROOT_ENV_FILE,
  loadEnvFiles,
} from "../../config/load-env-files.js";
import { Database } from "../../database/database.js";
import { AccountNoticeRepository } from "../../modules/governance/account-notice.repository.js";
import { RefreshTokenRepository } from "../../sessions/refresh-token.repository.js";
import { TwoStepRepository } from "../../two-step/two-step.repository.js";
import { UserRepository } from "../user.repository.js";
import { reportLines } from "./two-step-reset-report.js";
import { EXIT, USAGE, parseResetArgs } from "./two-step-reset-args.js";
import { TwoStepOperatorReset } from "./two-step-reset.service.js";

const write = (line: string): void => {
  process.stdout.write(`${line}\n`);
};

// Refused before any file is read or connection made.
const args = parseResetArgs(process.argv.slice(2));
if (!args.ok) {
  process.stderr.write(`${args.message}\n${USAGE}\n`);
  process.exit(EXIT.usage);
}

let code: number = EXIT.done;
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
    const reset = new TwoStepOperatorReset(
      app.get(UserRepository),
      app.get(TwoStepRepository),
      app.get(RefreshTokenRepository),
      app.get(AuditService),
      app.get(Database),
      app.get(AccountNoticeRepository),
    );
    const result = await reset.run(args.email);
    for (const line of reportLines(result)) write(line);
    if (result.outcome === "unknown-email") code = EXIT.unknownEmail;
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
  process.stderr.write(`The reset could not run. ${reason}\n`);
  code = EXIT.failed;
}
// An explicit exit: a failure after a pool or Redis connection opened could
// otherwise leave the process alive, and an operator script must end.
process.exit(code);
