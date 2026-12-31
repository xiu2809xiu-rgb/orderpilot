import { Inject, Injectable } from "@nestjs/common";
import { Database } from "../database.js";

/**
 * Holds off every change of the role matrix until the open transaction ends.
 * The version before still serves while a release gives permissions, and somebody
 * may revoke one in that moment. Without the lock the step would not see it yet,
 * and would give the permission back.
 */
@Injectable()
export class MatrixLockRepository {
  constructor(@Inject(Database) private readonly database: Database) {}

  /**
   * Waits for the changes that have begun. Reading goes on. The matrix writes its
   * two tables in this order as well, so neither side waits for the other.
   */
  async take(): Promise<void> {
    await this.database.client
      .$executeRaw`LOCK TABLE "RolePermission", "RevokedRolePermission" IN SHARE ROW EXCLUSIVE MODE`;
  }
}
