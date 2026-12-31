import { Readable, type Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { Inject, Injectable, Logger } from "@nestjs/common";
import {
  ROLE_LABELS,
  type AuditPackContents,
  type AuditPackScope,
  type AuditPackState,
  type OrderFlow,
  type Role,
} from "@orderpilot/shared";
import { Clock } from "../../common/clock.js";
import {
  ConflictError,
  DomainError,
  NotFoundError,
} from "../../common/domain-error.js";
import { errorNameOf } from "../../common/error-name.js";
import { AppConfig } from "../../config/app-config.js";
import { captureServerError } from "../../telemetry/sentry.js";
import type {
  DocumentActor,
  DocumentRequest,
} from "../documents/document-types.js";
import { WorkflowsService } from "../workflows/workflows.service.js";
import { AuditPackAuditor } from "./audit-pack.auditor.js";
import { packFileName } from "./domain/pack-names.js";
import { contentsOf } from "./domain/pack-plan.js";
import { PackSlots } from "./domain/pack-slots.js";
import type { PackPlan } from "./domain/pack-types.js";
import { PackBuild } from "./pack-build.js";
import { PackPlanner } from "./pack-planner.js";

/** As many packs as a small server makes while people work on it. */
const MOST_AT_ONCE = 2;
/** Whoever takes a pack more slowly than this gives the place to somebody else. */
const LONGEST_MS = 10 * 60_000;

const NOT_READY: Readonly<Record<Exclude<AuditPackState, "ready">, string>> = {
  empty: "There is nothing to put into this audit pack.",
  too_large:
    "This audit pack would be too large. Ask for a month or a single order instead.",
};

/** Audit packs (P-94, ADR 0131): what one would hold, and the pack itself. */
@Injectable()
export class AuditPacksService {
  private readonly logger = new Logger(AuditPacksService.name);
  private readonly slots = new PackSlots(MOST_AT_ONCE);

  constructor(
    @Inject(PackPlanner) private readonly planner: PackPlanner,
    @Inject(AuditPackAuditor) private readonly auditor: AuditPackAuditor,
    @Inject(WorkflowsService) private readonly workflows: WorkflowsService,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(AppConfig) private readonly config: AppConfig,
  ) {}

  async contents(
    actor: DocumentActor,
    scope: AuditPackScope,
    request: DocumentRequest,
  ): Promise<AuditPackContents> {
    return contentsOf(await this.planner.plan(actor, scope, request.traceId));
  }

  /**
   * Makes the pack and sends it to where `open` says. Whatever is wrong before
   * its first piece is thrown, while the answer can still say so. After that
   * the person sees a download that breaks off, the log says why, and the trail
   * has its row.
   */
  async send(
    actor: DocumentActor,
    scope: AuditPackScope,
    request: DocumentRequest,
    open: (fileName: string) => Writable,
  ): Promise<void> {
    const giveBack = this.slots.take(actor.sessionId);
    if (giveBack === null) {
      throw new DomainError(
        "RATE_LIMITED",
        "Another audit pack is being made. Try again when it is done.",
      );
    }
    try {
      const plan = await this.planner.plan(actor, scope, request.traceId);
      const { state } = contentsOf(plan);
      if (state !== "ready") {
        throw new ConflictError(NOT_READY[state], [
          { path: "value", message: state },
        ]);
      }
      await this.sendPieces(this.build(actor, plan, request), request, () =>
        open(packFileName(scope)),
      );
    } finally {
      giveBack();
    }
  }

  private async sendPieces(
    build: PackBuild,
    { traceId }: DocumentRequest,
    open: () => Writable,
  ): Promise<void> {
    const pieces = build.pieces();
    const failures: unknown[] = [];
    try {
      // A store that is down shows itself here, with the first file.
      const first = await pieces.next();
      const all = Readable.from(startingWith(first, pieces, failures));
      try {
        await pipeline(all, open(), {
          signal: AbortSignal.timeout(LONGEST_MS),
        });
      } catch (error) {
        this.report(traceId, error, failures);
      }
    } finally {
      // Ends the work wherever it stands, and does nothing when it is done.
      await pieces.return();
    }
  }

  /**
   * Nothing can be answered any more, so the filter that logs a failed request
   * never sees it: a failure of ours is reported here the way it does there. A
   * person who closed the page, or was too slow, is no failure.
   */
  private report(
    traceId: string,
    error: unknown,
    failures: readonly unknown[],
  ): void {
    if (failures.length === 0) {
      this.logger.warn(
        { traceId, errorName: errorNameOf(error) },
        "An audit pack was not taken to its end",
      );
      return;
    }
    const [err] = failures;
    this.logger.error({ traceId, err }, "An audit pack broke off");
    captureServerError(err, traceId);
  }

  private build(
    actor: DocumentActor,
    plan: PackPlan,
    request: DocumentRequest,
  ): PackBuild {
    const { scope } = plan;
    return new PackBuild({
      plan,
      index: {
        madeBy: `${actor.displayName}, ${ROLE_LABELS[actor.role]}`,
        madeAt: this.clock.now(),
        wanted: this.config.auditPacks.papers,
        synthetic: this.config.dataOrigin === "synthetic",
      },
      flowOf: (orderNo) => this.flowOf(orderNo, actor.role),
      finished: (pack) => this.auditor.built(actor, scope, pack, request),
      brokenOff: async (pack) => {
        try {
          await this.auditor.brokenOff(actor, scope, pack, request);
        } catch (error) {
          // The failure that broke it off is the one to report.
          this.logger.error(
            { traceId: request.traceId, errorName: errorNameOf(error) },
            "The audit row of a broken off audit pack was not written",
          );
        }
      },
    });
  }

  /** The order's history, masked for the role, or null for an order that no workflow runs. */
  private async flowOf(orderNo: string, role: Role): Promise<OrderFlow | null> {
    try {
      return await this.workflows.flow(orderNo, role);
    } catch (error) {
      if (error instanceof NotFoundError) return null;
      throw error;
    }
  }
}

/**
 * The pieces, with the first one again. What goes wrong while one is made is
 * kept in `failures`. A stream that closes throws its own error in at the
 * `yield`, which is why that stands outside the `try`.
 */
async function* startingWith(
  first: IteratorResult<Uint8Array, void>,
  rest: AsyncGenerator<Uint8Array, void, void>,
  failures: unknown[],
): AsyncGenerator<Uint8Array, void, void> {
  let piece = first;
  while (piece.done !== true) {
    yield piece.value;
    try {
      piece = await rest.next();
    } catch (error) {
      failures.push(error);
      throw error;
    }
  }
}
