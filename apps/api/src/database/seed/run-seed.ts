import "reflect-metadata";
import type { INestApplicationContext } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { nestOptions } from "../../bootstrap/nest-options.js";
import { AppModule } from "../../app.module.js";
import type { AppConfig } from "../../config/app-config.js";
import { SEEDERS } from "./seeders.js";

/** Runs every seeder with the parts of `app`, and says what each did. */
export async function seedWith(
  app: INestApplicationContext,
  log: (line: string) => void = () => undefined,
): Promise<void> {
  for (const seeder of SEEDERS) {
    log(`seed ${seeder.name}: ${await seeder.run(app)}`);
  }
}

/**
 * Runs every seeder against the database, Redis and storage that `config`
 * names, through the same modules the API uses. Safe to run again.
 */
export async function runSeed(
  config: AppConfig,
  log: (line: string) => void = () => undefined,
): Promise<void> {
  const app = await NestFactory.createApplicationContext(
    AppModule.register(config, "script"),
    nestOptions({ logger: false, abortOnError: false }),
  );
  try {
    await seedWith(app, log);
  } finally {
    await app.close();
  }
}
