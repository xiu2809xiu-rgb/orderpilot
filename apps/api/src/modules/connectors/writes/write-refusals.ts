import { Inject, Injectable } from "@nestjs/common";
import { AuditService } from "../../../audit/audit.service.js";
import { ConflictError, NotFoundError } from "../../../common/domain-error.js";
import { Database } from "../../../database/database.js";
import {
  WRITE_ENTITY,
  type Authorise,
  type StepRefusal,
  type WriteActor,
  type WriteRequestInfo,
} from "./write-types.js";

const actorOf = (actor: WriteActor) =>
  ({ kind: "user", userId: actor.id, role: actor.role }) as const;

/**
 * Refusals, audited the same way everywhere: one `connector.write.refused`
 * event with a fixed reason and the hash, never a command's values. They are
 * written outside any transaction, so a refusal is not rolled back with the
 * step it refused.
 */
@Injectable()
export class WriteRefusals {
  constructor(
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(Database)
    private readonly database: Pick<Database, "inTransaction">,
  ) {}

  async record(
    reason: StepRefusal,
    entityId: string,
    actor: WriteActor,
    info: WriteRequestInfo,
    extra: { readonly previewHash?: string; readonly step: string },
  ): Promise<void> {
    await this.audit.record({
      actor: actorOf(actor),
      action: "connector.write.refused",
      entityType: WRITE_ENTITY,
      entityId,
      summary: `A connector write step was refused: ${reason}`,
      changes: {
        reason,
        step: extra.step,
        ...(extra.previewHash === undefined
          ? {}
          : { previewHash: extra.previewHash }),
      },
      ip: info.ip,
      traceId: info.traceId,
    });
  }

  /** Records the refusal and throws the error a caller sees. */
  async refuse(
    reason: StepRefusal,
    entityId: string,
    actor: WriteActor,
    info: WriteRequestInfo,
    extra: { readonly previewHash?: string; readonly step: string },
  ): Promise<never> {
    await this.record(reason, entityId, actor, info, extra);
    if (reason === "unknown-approval") throw new NotFoundError("Approval");
    throw new ConflictError("This write cannot go ahead.", [
      { path: "reason", message: reason },
    ]);
  }

  /**
   * What every step does first. It does not start inside a caller's transaction,
   * which would take ours in: a refusal would be undone with it, the attempt
   * would not be committed before the call, and a rollback would free a spent
   * approval. Then the consumer's permission check runs. A refusal is audited as
   * `not-permitted` and rethrown as it came.
   */
  async authorised(
    authorise: Authorise,
    entityId: string,
    actor: WriteActor,
    info: WriteRequestInfo,
    extra: { readonly previewHash?: string; readonly step: string },
  ): Promise<void> {
    if (this.database.inTransaction) {
      throw new Error("A connector write cannot run inside a transaction.");
    }
    try {
      await authorise(actor);
    } catch (error) {
      await this.record("not-permitted", entityId, actor, info, extra);
      throw error;
    }
  }
}
