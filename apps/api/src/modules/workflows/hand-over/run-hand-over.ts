// `pnpm hand-over-submitted-orders`: run once by hand after area 2's handoff is
// bound (ADR 0073, decision 14). Safe to run again: a second run starts nothing.
import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "../../../app.module.js";
import { AppConfig } from "../../../config/app-config.js";
import { ConfigError } from "../../../config/config-error.js";
import {
  ENV_FILES,
  ROOT_ENV_FILE,
  loadEnvFiles,
} from "../../../config/load-env-files.js";
import { handOverSubmittedOrders } from "./hand-over-submitted-orders.js";

const print = (line: string): void => {
  process.stdout.write(`${line}\n`);
};

try {
  loadEnvFiles();
  const config = AppConfig.fromEnv(process.env, {
    createFile: ROOT_ENV_FILE,
    readFiles: ENV_FILES,
  });
  const app = await NestFactory.createApplicationContext(
    AppModule.register(config, "script"),
    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment -- Nest 12.6 made its options a class, and a literal is how its docs pass them
    { logger: false, abortOnError: false },
  );
  try {
    const { started, none, left } = await handOverSubmittedOrders(
      app,
      { ip: null, traceId: `hand-over-${randomUUID()}` },
      print,
    );
    print(
      `started ${String(started)}, answered none ${String(none)}, left ${String(left)}`,
    );
    // An order still without a workflow is for a person to look at.
    if (left > 0) process.exitCode = 1;
  } finally {
    await app.close();
  }
} catch (error) {
  if (error instanceof ConfigError) {
    process.stderr.write(`${error.message}\n`);
    process.exit(1);
  }
  throw error;
}
