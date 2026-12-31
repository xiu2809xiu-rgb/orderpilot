import type { Role } from "@orderpilot/shared";
import { ConflictError, DomainError } from "../../../common/domain-error.js";
import type { OrderActor } from "./order-state-machine.js";

/** Where an SPR is in its own flow, which no order waits on (ADR 0049). */
export const SPR_FLOW_STATUSES = [
  "WithCoordinator",
  "WithApprovers",
  "Approved",
  "Rejected",
  "HandedBack",
  "Ordered",
  "Withdrawn",
] as const;
export type SprFlowStatus = (typeof SPR_FLOW_STATUSES)[number];

/** What the machine needs to know of one SPR. Its item, cost and stock are the record's. */
export interface SprSnapshot {
  readonly status: SprFlowStatus;
  /** Who submitted it last, so only they may withdraw it. */
  readonly raisedByUserId: string;
  /** Who decided it, so only they may undo that; null while nobody has. */
  readonly decidedByUserId: string | null;
  /** When it entered this status, as an ISO time: how long it has been stuck. */
  readonly enteredAt: string;
}

export type SprCommand =
  | { readonly type: "SUBMITTED" }
  | { readonly type: "ROUTED" }
  | { readonly type: "APPROVED" }
  | { readonly type: "REJECTED"; readonly reason: string }
  | { readonly type: "DECISION_UNDONE" }
  | { readonly type: "HANDED_BACK" }
  | { readonly type: "VENDOR_PO_PLACED" }
  | { readonly type: "PLACEMENT_UNDONE" }
  | { readonly type: "WITHDRAWN"; readonly reason: string };

export type SprCommandType = SprCommand["type"];

/** One fact about an SPR: who did what, when, and the status before and after. */
export interface SprEvent {
  readonly type: SprCommandType;
  /** Null only on the event that starts the SPR. */
  readonly from: SprFlowStatus | null;
  readonly to: SprFlowStatus;
  readonly actor: OrderActor;
  readonly at: Date;
  readonly reason: string | null;
}

/** What an SPR waits on: the step, and the role that holds it. */
export interface SprWaitingOn {
  readonly step: string;
  readonly role: Role;
}

export interface SprTransitionResult {
  readonly state: SprSnapshot;
  readonly event: SprEvent;
  /** Null once nothing is left to do. */
  readonly waitingOn: SprWaitingOn | null;
}

/** `POLICY`: a person, and which person is area 4's policy to say. The service asks it first. */
const POLICY = "POLICY";

interface SprTransition {
  readonly on: SprCommandType;
  readonly from: readonly SprFlowStatus[];
  readonly to: SprFlowStatus;
  readonly by: Role | typeof POLICY;
  /** The one person who may, among those `by` lets try. */
  readonly only?: "raiser" | "decider";
}

/**
 * The SPR's flow as data, and the one place that says what can follow what. A
 * new SPR is the only move not listed: `start` makes it, with no status before it.
 */
const TRANSITIONS: readonly SprTransition[] = [
  // Corrected after a rejection. It goes through the coordinator again.
  {
    on: "SUBMITTED",
    from: ["Rejected"],
    to: "WithCoordinator",
    by: "PRODUCT_MANAGER",
  },
  {
    on: "ROUTED",
    from: ["WithCoordinator"],
    to: "WithApprovers",
    by: POLICY,
  },
  // Any one approver decides, and the first decision closes it (ADR 0056).
  { on: "APPROVED", from: ["WithApprovers"], to: "Approved", by: POLICY },
  { on: "REJECTED", from: ["WithApprovers"], to: "Rejected", by: POLICY },
  // Only until someone acts on the decision: a hand-back or a corrected SPR ends it.
  {
    on: "DECISION_UNDONE",
    from: ["Approved", "Rejected"],
    to: "WithApprovers",
    by: POLICY,
    only: "decider",
  },
  { on: "HANDED_BACK", from: ["Approved"], to: "HandedBack", by: POLICY },
  // The product manager or Support, by permission (assumed, A-51).
  {
    on: "VENDOR_PO_PLACED",
    from: ["HandedBack"],
    to: "Ordered",
    by: POLICY,
  },
  {
    on: "PLACEMENT_UNDONE",
    from: ["Ordered"],
    to: "HandedBack",
    by: POLICY,
  },
  // Not once it is approved: the approvers have agreed to the purchase by then.
  {
    on: "WITHDRAWN",
    from: ["WithCoordinator", "WithApprovers", "Rejected"],
    to: "Withdrawn",
    by: "PRODUCT_MANAGER",
    only: "raiser",
  },
];

/** Every event the table knows, so a test can notice one with no cases. */
export const SPR_TRANSITION_EVENTS: readonly SprCommandType[] = [
  ...new Set(TRANSITIONS.map((t) => t.on)),
];

const WAITING_ON: Readonly<Record<SprFlowStatus, SprWaitingOn | null>> = {
  WithCoordinator: { step: "routed", role: "SUPPORT" },
  WithApprovers: { step: "decided", role: "APPROVER" },
  Approved: { step: "handed-back", role: "SUPPORT" },
  Rejected: { step: "submitted", role: "PRODUCT_MANAGER" },
  HandedBack: { step: "vendor-po-placed", role: "PRODUCT_MANAGER" },
  Ordered: null,
  Withdrawn: null,
};

/** Who holds an SPR now, and for which step; null once nothing is left to do. */
export function sprWaitingOnOf(
  state: Pick<SprSnapshot, "status">,
): SprWaitingOn | null {
  return WAITING_ON[state.status];
}

/**
 * The state machine for an SPR's own flow, and the only code that decides its
 * status. It is pure, as the order's is: it returns the next state with the
 * event that records it, and it saves nothing and sends nothing.
 *
 * It does not know who raised or routed an SPR when someone decides it. That a
 * requester never approves their own is area 4's policy, which the service asks.
 */
export class SprStateMachine {
  /** Submits a new SPR. A person raises one, never the system or the AI. */
  start(actor: OrderActor, at: Date): SprTransitionResult {
    return resultOf(
      null,
      "WithCoordinator",
      { type: "SUBMITTED" },
      this.personFor("SUBMITTED", actor),
      at,
    );
  }

  /** Applies one command, or throws: FORBIDDEN for the wrong person, CONFLICT otherwise. */
  apply(
    state: SprSnapshot,
    command: SprCommand,
    actor: OrderActor,
    at: Date,
  ): SprTransitionResult {
    // Role first, so someone who may not act learns nothing about the SPR.
    const person = this.personFor(command.type, actor);

    const transition = TRANSITIONS.find(
      (t) => t.on === command.type && t.from.includes(state.status),
    );
    if (!transition) {
      throw new ConflictError(
        `An SPR at ${state.status} cannot take ${command.type}.`,
      );
    }

    // After the status, so that a second undo says it is undone and not whose it was.
    const allowed = onlyPersonOf(transition, state);
    if (allowed !== undefined && allowed !== person.userId) {
      throw notAllowed(command.type);
    }

    if (reasonOf(command) === "") {
      throw new ConflictError(
        `An SPR at ${state.status} cannot take ${command.type}: say why.`,
      );
    }

    return resultOf(state, transition.to, command, person, at);
  }

  /** Whether this actor may try the move at all, wherever the SPR is. */
  mayMake(type: SprCommandType, actor: OrderActor): boolean {
    // Each event has one row, so its first is its only one.
    const by = TRANSITIONS.find((t) => t.on === type)?.by;
    return actor.kind === "user" && (by === POLICY || by === actor.role);
  }

  private personFor(type: SprCommandType, actor: OrderActor): Person {
    if (actor.kind !== "user" || !this.mayMake(type, actor)) {
      throw notAllowed(type);
    }
    return actor;
  }
}

type Person = Extract<OrderActor, { kind: "user" }>;

function notAllowed(type: SprCommandType): DomainError {
  return new DomainError("FORBIDDEN", `You may not make ${type}.`);
}

/** The one user a move is kept for; undefined when it is kept for nobody. */
function onlyPersonOf(
  transition: SprTransition,
  state: SprSnapshot,
): string | null | undefined {
  switch (transition.only) {
    case "raiser":
      return state.raisedByUserId;
    case "decider":
      return state.decidedByUserId;
    default:
      return undefined;
  }
}

function resultOf(
  state: SprSnapshot | null,
  to: SprFlowStatus,
  command: SprCommand,
  person: Person,
  at: Date,
): SprTransitionResult {
  const next: SprSnapshot = {
    status: to,
    // Whoever sends it, new or corrected, stands behind its figures.
    raisedByUserId:
      state === null || command.type === "SUBMITTED"
        ? person.userId
        : state.raisedByUserId,
    decidedByUserId: deciderAfter(state, command, person),
    enteredAt: at.toISOString(),
  };
  return {
    state: next,
    waitingOn: sprWaitingOnOf(next),
    event: {
      type: command.type,
      from: state?.status ?? null,
      to,
      actor: person,
      at,
      reason: reasonOf(command),
    },
  };
}

function deciderAfter(
  state: SprSnapshot | null,
  command: SprCommand,
  person: Person,
): string | null {
  switch (command.type) {
    case "APPROVED":
    case "REJECTED":
      return person.userId;
    // An undo or a corrected SPR leaves it open for any approver again.
    case "DECISION_UNDONE":
    case "SUBMITTED":
      return null;
    default:
      return state?.decidedByUserId ?? null;
  }
}

/** The reason without the spaces around it; null for a move that needs none. */
function reasonOf(command: SprCommand): string | null {
  return "reason" in command ? command.reason.trim() : null;
}
