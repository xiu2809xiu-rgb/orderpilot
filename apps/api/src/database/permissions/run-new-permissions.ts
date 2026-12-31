import "reflect-metadata";
import type { INestApplicationContext } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { DEFAULT_ROLE_PERMISSIONS, ROLE_LABELS } from "@orderpilot/shared";
import { AuditService } from "../../audit/audit.service.js";
import { RolePermissionRepository } from "../../auth/role-permission.repository.js";
import { nestOptions } from "../../bootstrap/nest-options.js";
import type { AppConfig } from "../../config/app-config.js";
import { pairsToSeed } from "../../modules/governance/domain/matrix-rules.js";
import { RevokedPermissionRepository } from "../../modules/governance/revoked-permission.repository.js";
import { seedRolePermissions } from "../../modules/governance/role-permission-seed.js";
import { Database } from "../database.js";
import { MatrixLockRepository } from "./matrix-lock.repository.js";
import { NewPermissionsModule } from "./new-permissions.module.js";

/**
 * Gives each role the default permissions it lacks, in the database `config`
 * names, by the seed's own step and without the rest of the seed (#804). A
 * release runs it before the new version starts, because a permission that a
 * story adds would reach a database with people's data in no other way. What
 * somebody revoked stays revoked (ADR 0053), and a locked cell that was broken is
 * put right (ADR 0067), both as when the seed runs. Safe to run again, and says
 * what it did in one line.
 */
export async function runNewPermissions(config: AppConfig): Promise<string> {
  const app = await NestFactory.createApplicationContext(
    NewPermissionsModule.register(config),
    nestOptions({ logger: false, abortOnError: false }),
  );
  try {
    return await giveNewPermissions(app);
  } finally {
    await app.close();
  }
}

function giveNewPermissions(app: INestApplicationContext): Promise<string> {
  const permissions = app.get(RolePermissionRepository);
  const audit = app.get(AuditService, { strict: false });
  return app.get(Database, { strict: false }).transaction(async () => {
    await app.get(MatrixLockRepository).take();
    const held = new Set(
      (await permissions.all()).map(
        (pair) => `${pair.role}:${pair.permission}`,
      ),
    );
    const lacking = pairsToSeed(
      DEFAULT_ROLE_PERMISSIONS,
      await app.get(RevokedPermissionRepository).all(),
    ).filter((pair) => !held.has(`${pair.role}:${pair.permission}`));
    const said = await seedRolePermissions(app);
    // An empty matrix is that of a new server, because its locked cells keep the
    // app from emptying one. The first seed says that the database was filled, and
    // nobody's rights have changed.
    if (held.size === 0) return said;
    for (const { role, permission } of lacking) {
      await audit.record({
        actor: { kind: "system", name: "release" },
        action: "governance.permission.granted",
        entityType: "RolePermission",
        entityId: `${role}:${permission}`,
        summary: `The release gave ${permission} to ${ROLE_LABELS[role]}, a default of that role`,
        changes: { role, permission, granted: { from: false, to: true } },
        traceId: "release",
      });
    }
    return said;
  });
}
