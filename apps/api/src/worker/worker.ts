// The worker entry point (`node dist/worker/worker.js`): the same modules as
// the API, without a server. It works through the queues (ADR 0111), so that a
// long read of a document never takes the time or the memory of a request. It
// says that it is healthy with a file, for as long as Redis answers.
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "../app.module.js";
import { nestOptions } from "../bootstrap/nest-options.js";
import { applyDemoScenario } from "../common/demo-scenario.js";
import { AppConfig } from "../config/app-config.js";
import { ConfigError } from "../config/config-error.js";
import {
  ENV_FILES,
  ROOT_ENV_FILE,
  loadEnvFiles,
} from "../config/load-env-files.js";
import { AppLogger } from "../logging/app-logger.js";
import { createRootLogger } from "../logging/logger.config.js";
import { RedisService } from "../redis/redis.service.js";
import { initSentry } from "../telemetry/sentry.js";
import { initTelemetry } from "../telemetry/telemetry.js";
import { keepBeating } from "./heartbeat.js";

async function bootstrap(): Promise<void> {
  loadEnvFiles();
  const config = AppConfig.fromEnv(process.env, {
    createFile: ROOT_ENV_FILE,
    readFiles: ENV_FILES,
  });
  applyDemoScenario(config);
  initSentry(config);
  const telemetry = initTelemetry(config, { serviceName: "orderpilot-worker" });

  const app = await NestFactory.createApplicationContext(
    AppModule.register(config, "worker"),
    nestOptions({ bufferLogs: true }),
  );
  const logger = createRootLogger(config);
  app.useLogger(new AppLogger(logger));
  app.enableShutdownHooks();
  process.once("SIGTERM", () => void telemetry.shutdown());
  keepBeating(app.get(RedisService));
  logger.info({ appEnv: config.appEnv }, "worker started");
}

try {
  await bootstrap();
} catch (error) {
  if (error instanceof ConfigError) {
    // A person fixes this by reading it: no stack trace.
    process.stderr.write(`${error.message}\n`);
    process.exit(1);
  }
  throw error;
}
