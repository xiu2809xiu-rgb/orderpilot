import { Inject, Injectable } from "@nestjs/common";
import type { AuditPackScope } from "@orderpilot/shared";
import { AuditService } from "../../audit/audit.service.js";
import type {
  DocumentActor,
  DocumentRequest,
} from "../documents/document-types.js";
import { monthInWords } from "./domain/pack-words.js";

/** What left in a pack. */
export interface PackFigures {
  readonly orders: number;
  /** The papers whose file went in. The index is not counted. */
  readonly files: number;
  readonly bytes: number;
  /**
   * The server's own work on it, from finding its papers to its last piece. How
   * fast the person's connection took it is not in here.
   */
  readonly buildMs: number;
}

export interface FinishedPack extends PackFigures {
  /** The papers that only the index names. */
  readonly leftOut: number;
  /** Of the whole ZIP file, so a pack that turns up later can be told to be this one. */
  readonly sha256: string;
}

/** The scope in words. A number and never a name: a name can change, and the trail cannot. */
function scopeInWords({ kind, value }: AuditPackScope): string {
  return kind === "month" ? monthInWords(value) : `${kind} ${value}`;
}

/**
 * Writes the one audit row of a pack: who took which papers out, when and how
 * many, with the hash of the file. `buildMs` is the time to produce an audit
 * pack, one of our six measures. A key named `reason` would be shown masked to
 * everyone but the auditor, so none is.
 */
@Injectable()
export class AuditPackAuditor {
  constructor(@Inject(AuditService) private readonly audit: AuditService) {}

  async built(
    actor: DocumentActor,
    scope: AuditPackScope,
    pack: FinishedPack,
    request: DocumentRequest,
  ): Promise<void> {
    await this.write(
      actor,
      scope,
      "audit-pack.built",
      `${actor.displayName} took out an audit pack of ${scopeInWords(scope)}`,
      { ...pack },
      request,
    );
  }

  /** The person went away, or it failed half way: what had left by then had left. */
  async brokenOff(
    actor: DocumentActor,
    scope: AuditPackScope,
    pack: PackFigures,
    request: DocumentRequest,
  ): Promise<void> {
    await this.write(
      actor,
      scope,
      "audit-pack.broken-off",
      `An audit pack of ${scopeInWords(scope)} for ${actor.displayName} was broken off`,
      { ...pack },
      request,
    );
  }

  private async write(
    actor: DocumentActor,
    { kind, value }: AuditPackScope,
    action: string,
    summary: string,
    figures: Record<string, unknown>,
    request: DocumentRequest,
  ): Promise<void> {
    await this.audit.record({
      actor: { kind: "user", userId: actor.userId, role: actor.role },
      action,
      entityType: "AuditPack",
      entityId: `${kind}:${value}`,
      summary,
      changes: {
        scope: kind,
        value,
        ...figures,
        demoSession: actor.demo,
      },
      ip: request.ip,
      traceId: request.traceId,
    });
  }
}
