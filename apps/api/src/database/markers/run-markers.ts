import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { MigrationMarkerAuditor } from "../../audit/migration-marker.auditor.js";
import { nestOptions } from "../../bootstrap/nest-options.js";
import type { AppConfig } from "../../config/app-config.js";
import { MarkersModule } from "./markers.module.js";

/**
 * Turns the markers that data migrations left into audit events, in the
 * database `config` names, without the seed (#466). A deployment that never
 * seeds still records them. Safe to run again: a stamped marker writes nothing.
 * Returns how many events it wrote.
 *
 * An empty audit chain needs no first link: the first event is written with no
 * previous hash and the chain verifies from it. The seed's own genesis event
 * lands after it on a database that is seeded later, and verifies too.
 */
export async function runMarkers(config: AppConfig): Promise<number> {
  const app = await NestFactory.createApplicationContext(
    MarkersModule.register(config),
    nestOptions({ logger: false, abortOnError: false }),
  );
  try {
    return await app.get(MigrationMarkerAuditor).record();
  } finally {
    await app.close();
  }
}
