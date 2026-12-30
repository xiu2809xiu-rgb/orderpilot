import type { INestApplicationContext } from "@nestjs/common";
import { AuditEventRepository } from "../../audit/audit-event.repository.js";
import { AuditService } from "../../audit/audit.service.js";
import { AppConfig } from "../../config/app-config.js";
import { RedisService } from "../../redis/redis.service.js";
import { ObjectStorage } from "../../storage/object-storage.js";
import { Database } from "../database.js";
import { DemoResetRepository } from "./demo-reset.repository.js";
import { DemoReset } from "./demo-reset.service.js";

/**
 * The reset, made from the parts of a running app. It is no provider of any
 * module: the web app cannot be asked for it, only a script can make one.
 */
export function demoResetOf(
  app: INestApplicationContext,
  seed: () => Promise<void>,
): DemoReset {
  const database = app.get(Database);
  return new DemoReset(
    app.get(AppConfig),
    new DemoResetRepository(database),
    app.get(AuditEventRepository),
    app.get(AuditService),
    database,
    app.get(RedisService),
    app.get(ObjectStorage),
    seed,
  );
}
