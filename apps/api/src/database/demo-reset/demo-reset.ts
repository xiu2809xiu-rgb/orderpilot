// `node dist/database/demo-reset/demo-reset.js check|run --backup <file>`: puts
// the demo back to its sample data. infra/deploy/reset-demo.sh runs it every
// night, in the image that also applies the migrations (#731, ADR 0126).
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "../../app.module.js";
import { nestOptions } from "../../bootstrap/nest-options.js";
import { applyDemoScenario } from "../../common/demo-scenario.js";
import { errorNameOf } from "../../common/error-name.js";
import { AppConfig } from "../../config/app-config.js";
import { ConfigError } from "../../config/config-error.js";
import {
  ENV_FILES,
  ROOT_ENV_FILE,
  loadEnvFiles,
} from "../../config/load-env-files.js";
import { seedWith } from "../seed/run-seed.js";
import { refusalOfSettings } from "./demo-only.js";
import { EXIT, USAGE, parseDemoResetArgs } from "./demo-reset-args.js";
import { leftOver, reportLines } from "./demo-reset-report.js";
import { DemoResetRefused } from "./demo-reset.service.js";
import { demoResetOf } from "./demo-reset.wiring.js";
import { overDirectUrl } from "./direct-url.js";

const print = (line: string): void => {
  process.stdout.write(`${line}\n`);
};

// Before any file is read or connection made.
const args = parseDemoResetArgs(process.argv.slice(2));
if (!args.ok) {
  process.stderr.write(`${USAGE}\n`);
  process.exit(EXIT.usage);
}

/** The settings of the demo, or a refusal: no connection is made for anything else. */
function demoConfig(): AppConfig {
  const direct = overDirectUrl(process.env);
  if (!direct.ok) throw new DemoResetRefused(direct.reason);
  const config = AppConfig.fromEnv(direct.env, {
    createFile: ROOT_ENV_FILE,
    readFiles: ENV_FILES,
  });
  const refusal = refusalOfSettings(config);
  if (refusal !== null) throw new DemoResetRefused(refusal);
  return config;
}

async function main(mode: "check" | "run", backup: string): Promise<number> {
  const config = demoConfig();
  applyDemoScenario(config);
  const app = await NestFactory.createApplicationContext(
    AppModule.register(config, "script"),
    nestOptions({ logger: false, abortOnError: false }),
  );
  try {
    const reset = demoResetOf(app, () => seedWith(app, print));
    if (mode === "check") {
      const refusal = await reset.refusal();
      if (refusal !== null) throw new DemoResetRefused(refusal);
      print("This is the demo, and nothing speaks against a reset.");
      return EXIT.done;
    }
    const result = await reset.run(backup);
    for (const line of reportLines(result, backup)) print(line);
    return leftOver(result) ? EXIT.leftOver : EXIT.done;
  } finally {
    await app.close();
  }
}

let code: number;
try {
  loadEnvFiles();
  code = await main(args.mode, args.backup);
} catch (error) {
  // Only our own words or the name of an error: a message from elsewhere could
  // carry a connection string or a row.
  const refused = error instanceof DemoResetRefused;
  const why =
    refused || error instanceof ConfigError
      ? error.message
      : errorNameOf(error);
  process.stderr.write(
    refused ? `Not reset. ${why}\n` : `The reset could not run. ${why}\n`,
  );
  code = refused ? EXIT.refused : EXIT.failed;
}
// An explicit exit: a pool or Redis connection could otherwise keep it alive.
process.exit(code);
