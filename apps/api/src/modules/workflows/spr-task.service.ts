import { Inject, Injectable } from "@nestjs/common";
import type {
  SprCommandType,
  SprTransitionResult,
} from "./domain/spr-state-machine.js";
import { sprTaskIn } from "./domain/spr-task.js";
import { WorkflowTaskRepository } from "./workflow-task.repository.js";

const UNDOES: ReadonlySet<SprCommandType> = new Set([
  "DECISION_UNDONE",
  "PLACEMENT_UNDONE",
]);

/**
 * Keeps the one task of an SPR of its own flow with whoever holds the SPR.
 *
 * Each step taken opens a row of its own, also in a second round: the sweep
 * sends each reminder once for a row, so a row used again would never remind
 * anyone of the second round. Only an undo gives a row back, on the time it
 * had, because the team never stopped being asked.
 */
@Injectable()
export class SprTaskService {
  constructor(
    @Inject(WorkflowTaskRepository)
    private readonly tasks: WorkflowTaskRepository,
  ) {}

  /** For the transaction that saves the move, once it is saved. */
  async follow(
    recordNo: string,
    { state, event }: SprTransitionResult,
  ): Promise<void> {
    const undoes = UNDOES.has(event.type);
    const held = event.from && sprTaskIn(event.from);
    if (undoes || event.type === "WITHDRAWN") {
      // Nobody did what they were asked: it is called off, and not done.
      await this.tasks.cancelOpen(recordNo, event.at);
    } else if (held) {
      await this.tasks.closeIfOpen(recordNo, [held.kind], event.at);
    }

    const next = sprTaskIn(state.status);
    if (!next) return;
    if (undoes) {
      await this.tasks.reopenLast(recordNo, next.kind);
      return;
    }
    await this.tasks.addTask({
      orderRef: recordNo,
      kind: next.kind,
      title: next.title,
      assigneeRole: next.role,
      recordNo,
      now: event.at,
      dueAt: await this.tasks.dueFor(next.kind, event.at),
    });
  }
}
