import {
  compareDecimal,
  isDecimalString,
  type HoldSource,
  type NavisionStatus,
  type OrderStatus,
  type PaymentType,
  type Role,
} from "@orderpilot/shared";
import { ConflictError, DomainError } from "../../../common/domain-error.js";

/** Who made a transition. The fields match `WorkflowEvent`'s actor columns. */
export type OrderActor =
  | {
      readonly kind: "user";
      readonly userId: string;
      readonly name: string;
      readonly role: Role;
    }
  | {
      readonly kind: "system";
      readonly name: string;
      /**
       * The person whose click the system passes on, such as area 1's submit,
       * so the trail names them as well as the system (ADR 0072).
       */
      readonly onBehalfOf?: { readonly userId: string; readonly name: string };
    };

/** How the trail names an actor: the system, and whom it acted for. */
export function actorLabelOf(actor: OrderActor): string {
  return actor.kind === "system" && actor.onBehalfOf
    ? `${actor.name} for ${actor.onBehalfOf.name}`
    : actor.name;
}

/** What one order's state machine needs to know, and nothing else about the order. */
export interface OrderSnapshot {
  readonly status: OrderStatus;
  /** The prepayment that must be confirmed before packing; null when none is asked for. */
  readonly prepaymentDue: string | null;
  /** The answer of the stock check; null until it has run. */
  readonly stockCoversOrder: boolean | null;
  /** Every hold on the order, as `holdKeyOf` names them. It can have several at once. */
  readonly holds: readonly string[];
  /** Where a held order returns to; null when it is not on hold. */
  readonly resumeTo: OrderStatus | null;
  /** When it entered this status, as an ISO time. A second hold on a held order is not a new status. */
  readonly enteredAt: string;
  /** Whether a sales approval was given, while the rule asks for one; absent otherwise. */
  readonly salesApproved?: boolean;
  /** Who gave it, so only they may undo it. */
  readonly salesApprovedByUserId?: string;
  /**
   * Who raised the order: the person who started its workflow. A sales
   * approval needs it, so the requester never approves their own. Absent on
   * the seeded samples, which nobody raised.
   */
  readonly raisedByUserId?: string;
  /** The order's total, what a sales limit is set against, when it was given at the start. */
  readonly orderTotal?: string;
  /**
   * The customer's PO version the order runs on, from 1 (ADR 0072). Absent on
   * orders that never said, which count as version 1.
   */
  readonly poVersionNo?: number;
  /**
   * Where a cancelled order stopped, and why, so its steps can still say what
   * was done; absent on every order not cancelled.
   */
  readonly cancelled?: {
    /** The step it waited on when it was cancelled; null if it waited on none. */
    readonly atStep: string | null;
    readonly reason: string;
  };
  /**
   * An SPR was raised on this stock check: from its raise, through its
   * decision, until it is withdrawn or a revised PO starts a new check. The
   * check cannot be undone under it. Absent on orders from before it was kept.
   */
  readonly sprRaised?: boolean;
}

export type OrderCommand =
  | {
      readonly type: "FIELDS_CONFIRMED";
      readonly allFieldsConfirmed: boolean;
    }
  | { readonly type: "STOCK_CHECKED"; readonly stockCoversOrder: boolean }
  | { readonly type: "STOCK_CHECK_UNDONE" }
  | {
      /** A person confirmed a newer version of the customer's PO (#251, point 5). */
      readonly type: "PO_REVISED";
      readonly poVersionNo: number;
      readonly total: string;
      readonly prepaymentDue: string | null;
    }
  | { readonly type: "SPR_RAISED" }
  | { readonly type: "SPR_RAISE_WITHDRAWN" }
  | { readonly type: "SPR_APPROVED" }
  | { readonly type: "SPR_REJECTED"; readonly reason: string }
  | { readonly type: "SPR_DECISION_UNDONE" }
  | { readonly type: "SALES_APPROVED"; readonly byUserId: string }
  | { readonly type: "SALES_APPROVAL_UNDONE" }
  | { readonly type: "PI_SENT" }
  | { readonly type: "PI_SEND_UNDONE" }
  | {
      readonly type: "PAYMENT_CONFIRMED";
      readonly paymentType: PaymentType;
      /** Everything confirmed so far against the prepayment. */
      readonly amount: string;
    }
  | { readonly type: "PAYMENT_UNDONE" }
  | { readonly type: "PACKING_STARTED" }
  | { readonly type: "PACKING_UNDONE" }
  | { readonly type: "INVOICED" }
  | { readonly type: "RELEASED" }
  | { readonly type: "SHIPPING_DETAILS_SENT" }
  | { readonly type: "SHIPPING_DOCUMENTS_RECEIVED" }
  | {
      readonly type: "HOLD_RAISED";
      readonly source: HoldSource;
      /** Which check or payment it is, so one passing never clears another's hold. */
      readonly ref?: string;
      readonly reason: string;
    }
  | {
      readonly type: "HOLD_CLEARED";
      readonly source: HoldSource;
      readonly ref?: string;
    }
  | {
      readonly type: "CANCELLED";
      readonly reason: string;
      /** Refuse unless the short-stock hold alone keeps the order (#251, point 5). */
      readonly onlyIfHeldFor?: "stock";
    };

export type OrderCommandType = OrderCommand["type"];

/** One fact about an order: who did what, when, and the status before and after. */
export interface OrderEvent {
  readonly type: OrderCommandType | "ORDER_STARTED";
  /** Null only on the event that starts the order. */
  readonly from: OrderStatus | null;
  readonly to: OrderStatus;
  readonly actor: OrderActor;
  readonly at: Date;
  readonly reason: string | null;
  readonly data: Readonly<Record<string, string>> | null;
}

export interface OrderTransitionResult {
  readonly state: OrderSnapshot;
  readonly event: OrderEvent;
  /** The step the order now waits on; null once it has finished. */
  readonly currentStep: string | null;
}

/** What names a hold: its source, and which check or payment when the source says. */
export function holdKeyOf(hold: {
  readonly source: HoldSource;
  readonly ref?: string;
}): string {
  return hold.ref ? `${hold.source}:${hold.ref}` : hold.source;
}

/**
 * Rules Spectra has not confirmed yet, so they are settings and not code
 * (assumption A-21). Which role does what is not here: it is in the table.
 */
export interface OrderFlowRules {
  /** A shortfall must go through an approved SPR before the PI can be sent. */
  readonly sprRequiredOnShortfall: boolean;
  /**
   * A sales order waits for a management approver before its PI goes out.
   * Spectra has none today (A-19), so it is off unless SALES_APPROVAL is on.
   */
  readonly salesApprovalRequired: boolean;
}

export const DEFAULT_ORDER_FLOW_RULES: OrderFlowRules = {
  sprRequiredOnShortfall: true,
  salesApprovalRequired: false,
};

/** The injection token for the rules, so a setting can replace the default. */
export const ORDER_FLOW_RULES = Symbol("ORDER_FLOW_RULES");

/** `SYSTEM`: another area reports it. No person can press it directly. */
const SYSTEM = "SYSTEM";

/**
 * `POLICY`: a person, and which person is area 4's policy to say: limits,
 * substitutes and escalation reach beyond one role. The service asks it first.
 */
const POLICY = "POLICY";

/** `RESUME`: back to wherever the order was when it was held. */
const RESUME = "RESUME";

interface Transition {
  readonly on: OrderCommandType;
  readonly from: readonly OrderStatus[];
  readonly to: OrderStatus | typeof RESUME;
  readonly by: Role | typeof SYSTEM | typeof POLICY;
}

// Goods have left once an order is Released, so these cannot be cancelled.
const CANCELLABLE: readonly OrderStatus[] = [
  "Received",
  "Confirmed",
  "StockChecked",
  "AwaitingSpr",
  "SprApproved",
  "AwaitingPayment",
  "Paid",
  "Packing",
  "Invoiced",
];

/**
 * The sales flow as data, and the one place that says what can follow what. A
 * new step is a new row here with its tests. When a legal move still has to be
 * refused (the payment gate, say), that is `refusalOf`, below.
 */
const TRANSITIONS: readonly Transition[] = [
  {
    on: "FIELDS_CONFIRMED",
    from: ["Received"],
    to: "Confirmed",
    by: "SUPPORT",
  },
  {
    on: "STOCK_CHECKED",
    from: ["Confirmed"],
    to: "StockChecked",
    by: "PRODUCT_MANAGER",
  },
  // Undo after the product manager answers, while nothing has followed it.
  // From the short-stock hold too, which the check itself raised.
  {
    on: "STOCK_CHECK_UNDONE",
    from: ["StockChecked", "OnHold"],
    to: "Confirmed",
    by: "PRODUCT_MANAGER",
  },
  // Area 1 reports a newer PO version, confirmed by a person (ADR 0072). The
  // order goes back to its stock check. Once the PI has gone, the PI must be
  // reversed and reissued first, so later statuses are not listed.
  {
    on: "PO_REVISED",
    from: ["Confirmed", "StockChecked", "AwaitingSpr", "SprApproved", "OnHold"],
    to: "Confirmed",
    by: SYSTEM,
  },
  // For the seeded samples only, from here to the undo of the decision, until
  // they move off this path. An SPR raised from stock is no order's and has a
  // machine of its own, `spr-state-machine.ts` (ADR 0136).
  {
    on: "SPR_RAISED",
    from: ["StockChecked"],
    to: "AwaitingSpr",
    by: "PRODUCT_MANAGER",
  },
  // The product manager takes a raise back before anyone has decided it, as the
  // Undo after Raise does; a decided SPR is undone through SPR_DECISION_UNDONE.
  {
    on: "SPR_RAISE_WITHDRAWN",
    from: ["AwaitingSpr"],
    to: "StockChecked",
    by: "PRODUCT_MANAGER",
  },
  {
    on: "SPR_APPROVED",
    from: ["AwaitingSpr"],
    to: "SprApproved",
    by: POLICY,
  },
  // Back to the stock check, so that a corrected SPR is raised and approved
  // afresh. If the stock is short, the PI stays blocked until one is.
  {
    on: "SPR_REJECTED",
    from: ["AwaitingSpr"],
    to: "StockChecked",
    by: POLICY,
  },
  // Only until the order moves on: once a PI has gone, the table refuses it.
  {
    on: "SPR_DECISION_UNDONE",
    from: ["SprApproved", "StockChecked"],
    to: "AwaitingSpr",
    by: POLICY,
  },
  // A sales approval, only while the rule asks for one: the order stays where
  // it is, and its PI may then go out. Who may approve is area 4's policy.
  {
    on: "SALES_APPROVED",
    from: ["StockChecked", "SprApproved"],
    to: RESUME,
    by: POLICY,
  },
  {
    on: "SALES_APPROVAL_UNDONE",
    from: ["StockChecked", "SprApproved"],
    to: RESUME,
    by: POLICY,
  },
  {
    on: "PI_SENT",
    from: ["StockChecked", "SprApproved"],
    to: "AwaitingPayment",
    by: "SUPPORT",
  },
  {
    on: "PAYMENT_CONFIRMED",
    from: ["AwaitingPayment"],
    to: "Paid",
    by: "FINANCE",
  },
  // Undo after Support marks the PI sent, while nothing has followed it. A PI
  // that really went out wrong is fixed by reverse and reissue instead (#251).
  {
    on: "PI_SEND_UNDONE",
    from: ["AwaitingPayment"],
    to: "StockChecked",
    by: "SUPPORT",
  },
  // Undo after Finance confirms; only until the warehouse has started packing.
  {
    on: "PAYMENT_UNDONE",
    from: ["Paid"],
    to: "AwaitingPayment",
    by: "FINANCE",
  },
  {
    on: "PACKING_STARTED",
    from: ["AwaitingPayment", "Paid"],
    to: "Packing",
    by: "WAREHOUSE",
  },
  // Undo after the warehouse marks it packed; only until Support has invoiced it.
  // Back to Paid, or to waiting for payment when no prepayment was due.
  {
    on: "PACKING_UNDONE",
    from: ["Packing"],
    to: "Paid",
    by: "WAREHOUSE",
  },
  { on: "INVOICED", from: ["Packing"], to: "Invoiced", by: "SUPPORT" },
  { on: "RELEASED", from: ["Invoiced"], to: "Released", by: "WAREHOUSE" },
  {
    on: "SHIPPING_DETAILS_SENT",
    from: ["Released"],
    to: "AwaitingShippingDocuments",
    by: "SUPPORT",
  },
  {
    on: "SHIPPING_DOCUMENTS_RECEIVED",
    from: ["AwaitingShippingDocuments"],
    to: "Closed",
    by: "LOGISTICS",
  },
  {
    on: "HOLD_RAISED",
    from: [...CANCELLABLE, "Released", "AwaitingShippingDocuments", "OnHold"],
    to: "OnHold",
    by: SYSTEM,
  },
  { on: "HOLD_CLEARED", from: ["OnHold"], to: RESUME, by: SYSTEM },
  {
    on: "CANCELLED",
    from: [...CANCELLABLE, "OnHold"],
    to: "Cancelled",
    by: "SUPPORT",
  },
];

/** Every event the table knows, so a test can notice one with no cases. */
export const TRANSITION_EVENTS: readonly OrderCommandType[] = [
  ...new Set(TRANSITIONS.map((t) => t.on)),
];

/** Payment types that satisfy the gate. A deposit or a balance does not. */
const GATE_PAYMENT_TYPES: readonly PaymentType[] = [
  "prepayment",
  "full-payment",
];

/** What an order waits on: the step, and the role whose move takes it on. */
export interface WaitingOn {
  readonly step: string;
  readonly role: Role;
}

/** What each status normally waits on. Closed and Cancelled wait on nothing. */
const WAITING_ON: Readonly<Record<OrderStatus, WaitingOn | null>> = {
  Received: { step: "fields-confirmed", role: "SUPPORT" },
  Confirmed: { step: "stock-checked", role: "PRODUCT_MANAGER" },
  StockChecked: { step: "pi-sent", role: "SUPPORT" },
  AwaitingSpr: { step: "spr-approval", role: "APPROVER" },
  SprApproved: { step: "pi-sent", role: "SUPPORT" },
  AwaitingPayment: { step: "payment-confirmed", role: "FINANCE" },
  Paid: { step: "packed", role: "WAREHOUSE" },
  Packing: { step: "invoiced", role: "SUPPORT" },
  Invoiced: { step: "shipping-documents", role: "WAREHOUSE" },
  Released: { step: "shipping-documents", role: "SUPPORT" },
  AwaitingShippingDocuments: { step: "shipping-documents", role: "LOGISTICS" },
  Closed: null,
  OnHold: null,
  Cancelled: null,
};

/**
 * What an order waits on. The facts can change the answer: on a shortfall the
 * next move is raising an SPR, and with no prepayment due nothing waits on
 * Finance. A held order stays on what it was held at.
 */
export function waitingOnOf(
  state: OrderSnapshot,
  rules: OrderFlowRules = DEFAULT_ORDER_FLOW_RULES,
): WaitingOn | null {
  // Held for the customer's revised PO, which Support asks for, even when
  // another hold waits with it: nobody else can move the order on.
  if (heldForStock(state)) {
    return { step: "stock-checked", role: "SUPPORT" };
  }
  const status = state.status === "OnHold" ? state.resumeTo : state.status;
  if (status === null) return null;
  if (
    status === "StockChecked" &&
    rules.sprRequiredOnShortfall &&
    state.stockCoversOrder === false
  ) {
    return { step: "spr-approval", role: "PRODUCT_MANAGER" };
  }
  if (status === "AwaitingPayment" && state.prepaymentDue === null) {
    return { step: "packed", role: "WAREHOUSE" };
  }
  // Ready for its PI, but waiting for the sales approval the rule asks for.
  if (
    rules.salesApprovalRequired &&
    !state.salesApproved &&
    (status === "StockChecked" || status === "SprApproved")
  ) {
    return { step: "pi-sent", role: "APPROVER" };
  }
  return WAITING_ON[status];
}

/** The step an order is on. */
export function currentStepOf(
  state: OrderSnapshot,
  rules: OrderFlowRules = DEFAULT_ORDER_FLOW_RULES,
): string | null {
  return waitingOnOf(state, rules)?.step ?? null;
}

/**
 * Where OrderPilot's states meet Business Central's Sales Header Status: an assumption
 * to confirm at the briefing call. Closed and Cancelled are ours alone.
 */
export function navisionStatusOf(state: OrderSnapshot): NavisionStatus | null {
  const status = state.status === "OnHold" ? state.resumeTo : state.status;
  switch (status) {
    // Only a seeded sample waits on an SPR (ADR 0136). The line goes with them (A-36).
    case "AwaitingSpr":
      return "Pending Approval";
    case "AwaitingPayment":
      return state.prepaymentDue === null ? "Open" : "Pending Prepayment";
    case "Paid":
    case "Packing":
    case "Invoiced":
    case "Released":
    case "AwaitingShippingDocuments":
      return "Released";
    case "Closed":
    case "Cancelled":
    case "OnHold":
    case null:
      return null;
    default:
      return "Open";
  }
}

/**
 * What is still to be done with an order's goods: take them from stock, ship
 * what is packed, or nothing.
 */
export type GoodsLeft = "to-pack" | "to-ship" | "none";

const GOODS_LEFT: Readonly<Record<OrderStatus, GoodsLeft>> = {
  Received: "to-pack",
  Confirmed: "to-pack",
  StockChecked: "to-pack",
  AwaitingSpr: "to-pack",
  SprApproved: "to-pack",
  AwaitingPayment: "to-pack",
  Paid: "to-pack",
  OnHold: "to-pack",
  // The warehouse has packed them, so today's stock no longer matters.
  Packing: "to-ship",
  Invoiced: "to-ship",
  // The forwarder has them, or the order is over.
  Released: "none",
  AwaitingShippingDocuments: "none",
  Closed: "none",
  Cancelled: "none",
};

/**
 * An order can be short of stock only while its goods are to pack, and it is
 * still to ship until none are left. A held order is where it was held.
 */
export function goodsLeftOf(
  state: Pick<OrderSnapshot, "status" | "resumeTo">,
): GoodsLeft {
  const status = state.status === "OnHold" ? state.resumeTo : state.status;
  return GOODS_LEFT[status ?? "OnHold"];
}

/**
 * The order state machine for the sales flow, and the only code that decides
 * an order's status. It is pure: each call takes the current state and returns
 * the next state with the event that records it. It changes nothing it is
 * given, saves nothing and sends nothing, so that a service can apply the state
 * and the event in one transaction.
 */
export class OrderStateMachine {
  constructor(
    private readonly rules: OrderFlowRules = DEFAULT_ORDER_FLOW_RULES,
  ) {}

  /**
   * Starts an order. Support opens one by hand, or the system from area 1's
   * handoff, which starts it on behalf of the person who submitted it.
   */
  start(
    actor: OrderActor,
    at: Date,
    facts: {
      readonly prepaymentDue: string | null;
      /** The order's total, for a sales limit; optional. */
      readonly total?: string;
      /**
       * The fields were typed by the person who submitted the order, so there
       * is nothing uncertain to review and the order starts at Confirmed.
       */
      readonly fieldsConfirmed?: boolean;
      /** Who raised it, when the system starts it for them; a person who starts it raised it. */
      readonly raisedByUserId?: string;
      readonly poVersionNo?: number;
    },
  ): OrderTransitionResult {
    if (actor.kind === "user" && actor.role !== "SUPPORT") {
      throw new DomainError("FORBIDDEN", "You may not start an order.");
    }
    const due = facts.prepaymentDue;
    const badDue = refusalOfDue(due);
    if (badDue) throw new ConflictError(badDue);
    if (facts.poVersionNo !== undefined && !isPoVersionNo(facts.poVersionNo)) {
      throw new ConflictError("The PO version must be a whole number from 1.");
    }
    // Whoever starts the workflow raised the order (#251, point 9).
    const raisedBy =
      actor.kind === "user" ? actor.userId : facts.raisedByUserId;
    const status: OrderStatus = facts.fieldsConfirmed
      ? "Confirmed"
      : "Received";
    const state: OrderSnapshot = {
      status,
      prepaymentDue: due,
      stockCoversOrder: null,
      holds: [],
      resumeTo: null,
      enteredAt: at.toISOString(),
      ...(raisedBy === undefined ? {} : { raisedByUserId: raisedBy }),
      ...(facts.total === undefined ? {} : { orderTotal: facts.total }),
      ...(facts.poVersionNo === undefined
        ? {}
        : { poVersionNo: facts.poVersionNo }),
    };
    const data: Record<string, string> = {
      ...(due === null ? {} : { prepaymentDue: due }),
      ...(facts.fieldsConfirmed ? { fields: "order-form" } : {}),
    };
    return {
      state,
      currentStep: currentStepOf(state, this.rules),
      event: {
        type: "ORDER_STARTED",
        from: null,
        to: status,
        actor,
        at,
        reason: null,
        data: withPerson(Object.keys(data).length === 0 ? null : data, actor),
      },
    };
  }

  /** Applies one command, or throws: FORBIDDEN for the wrong actor, CONFLICT otherwise. */
  apply(
    state: OrderSnapshot,
    command: OrderCommand,
    actor: OrderActor,
    at: Date,
  ): OrderTransitionResult {
    // Role first, so someone who may not act learns nothing about the order.
    this.assertActor(command.type, actor);

    const transition = TRANSITIONS.find(
      (t) => t.on === command.type && t.from.includes(state.status),
    );
    if (!transition) {
      throw new ConflictError(
        `An order at ${state.status} cannot take ${command.type}.`,
      );
    }

    const refusal = this.refusalOf(state, command);
    if (refusal) {
      throw new ConflictError(
        `An order at ${state.status} cannot take ${command.type}: ${refusal}`,
      );
    }

    const moved = nextState(state, command, transition, this.rules);
    const next: OrderSnapshot =
      moved.status === state.status
        ? moved
        : { ...moved, enteredAt: at.toISOString() };
    return {
      state: next,
      currentStep: currentStepOf(next, this.rules),
      event: {
        type: command.type,
        from: state.status,
        to: next.status,
        actor,
        at,
        reason: reasonOf(command),
        data: withPerson(dataOf(command, state), actor),
      },
    };
  }

  /** Whether this actor may make the move at all, wherever the order is. */
  mayMake(type: OrderCommandType, actor: OrderActor): boolean {
    // Every row of one event names the same actor.
    const by = TRANSITIONS.find((t) => t.on === type)?.by;
    return actor.kind === "system"
      ? by === SYSTEM
      : by === POLICY || by === actor.role;
  }

  private assertActor(type: OrderCommandType, actor: OrderActor): void {
    if (!this.mayMake(type, actor)) {
      throw new DomainError("FORBIDDEN", `You may not make ${type}.`);
    }
  }

  /** Why a move the table allows must still be refused, or null when it may go ahead. */
  private refusalOf(
    state: OrderSnapshot,
    command: OrderCommand,
  ): string | null {
    switch (command.type) {
      case "FIELDS_CONFIRMED":
        return command.allFieldsConfirmed
          ? null
          : "a person must confirm every uncertain field first.";
      case "PI_SENT":
        if (
          state.status === "StockChecked" &&
          this.rules.sprRequiredOnShortfall &&
          !state.stockCoversOrder
        ) {
          return "the stock is short, so an SPR must be approved first.";
        }
        return this.rules.salesApprovalRequired && !state.salesApproved
          ? "a sales approval is needed first."
          : null;
      case "SALES_APPROVED":
        if (!this.rules.salesApprovalRequired) {
          return "no sales approval is asked for.";
        }
        return state.salesApproved ? "it is already approved." : null;
      case "SALES_APPROVAL_UNDONE":
        return state.salesApproved ? null : "it has no sales approval to undo.";
      case "STOCK_CHECK_UNDONE":
        if (state.status === "OnHold" && !heldOnlyForStock(state)) {
          return "a check or a payment holds it too.";
        }
        if (state.sprRaised) {
          return "an SPR was raised on this stock check.";
        }
        return state.salesApproved
          ? "undo the sales approval given on it first."
          : null;
      case "PO_REVISED":
        if (state.status === "OnHold" && !heldOnlyForStock(state)) {
          return "a check or a payment holds it too.";
        }
        if (
          !isPoVersionNo(command.poVersionNo) ||
          command.poVersionNo <= poVersionOf(state)
        ) {
          return "it is not a newer PO version.";
        }
        return refusalOfDue(command.prepaymentDue);
      case "PAYMENT_CONFIRMED":
        return refusalOfPayment(state, command.paymentType, command.amount);
      case "PACKING_STARTED":
        return state.status === "AwaitingPayment" &&
          state.prepaymentDue !== null
          ? "the prepayment must be confirmed by Finance first."
          : null;
      case "SPR_REJECTED":
        return command.reason.trim() ? null : "say why it was rejected.";
      // Back at the stock check only a rejected SPR can be undone: never on a
      // covered order, or once a withdrawal or a revised PO cleared the SPR.
      case "SPR_DECISION_UNDONE":
        return state.status === "StockChecked" &&
          (state.stockCoversOrder !== false || state.sprRaised === false)
          ? "no SPR was decided on this stock check."
          : null;
      case "HOLD_RAISED":
        if (!command.reason.trim()) return "say why it is held.";
        return state.holds.includes(holdKeyOf(command))
          ? "it already has that hold."
          : null;
      case "HOLD_CLEARED":
        return state.holds.includes(holdKeyOf(command))
          ? null
          : "it does not have that hold.";
      case "CANCELLED":
        if (!command.reason.trim()) return "say why it is cancelled.";
        if (command.onlyIfHeldFor === "stock" && !heldOnlyForStock(state)) {
          return "it is not held for short stock alone.";
        }
        // A held order keeps the limit of the status it was held from.
        return state.status === "OnHold" &&
          state.resumeTo !== null &&
          !CANCELLABLE.includes(state.resumeTo)
          ? "its goods have already gone."
          : null;
      default:
        return null;
    }
  }
}

/** Held by the short-stock hold and nothing else, which a revised PO, an undo or Support's cancel lifts. */
export function heldOnlyForStock(state: OrderSnapshot): boolean {
  return (
    state.status === "OnHold" &&
    state.holds.length === 1 &&
    state.holds[0] === "stock"
  );
}

/** Held for short stock, with or without other holds beside it. */
function heldForStock(state: OrderSnapshot): boolean {
  return state.status === "OnHold" && state.holds.includes("stock");
}

/** Orders that never recorded their PO version run on version 1. */
function poVersionOf(state: OrderSnapshot): number {
  return state.poVersionNo ?? 1;
}

function isPoVersionNo(value: number): boolean {
  return Number.isInteger(value) && value >= 1;
}

/** A bad amount would be stored, and would open or jam the gate later. */
function refusalOfDue(due: string | null): string | null {
  return due !== null &&
    (!isDecimalString(due) || compareDecimal(due, "0") <= 0)
    ? "The prepayment due must be an amount above zero, or none at all."
    : null;
}

function refusalOfPayment(
  state: OrderSnapshot,
  paymentType: PaymentType,
  amount: string,
): string | null {
  if (state.prepaymentDue === null) return "no prepayment is due.";
  if (!isDecimalString(amount)) return "the amount is not a number.";
  if (!GATE_PAYMENT_TYPES.includes(paymentType)) {
    return `a ${paymentType} payment does not open the gate.`;
  }
  return compareDecimal(amount, state.prepaymentDue) < 0
    ? "the amount does not cover the prepayment due."
    : null;
}

function nextState(
  state: OrderSnapshot,
  command: OrderCommand,
  transition: Transition,
  rules: OrderFlowRules,
): OrderSnapshot {
  switch (command.type) {
    case "STOCK_CHECKED":
      return {
        ...state,
        status: "StockChecked",
        stockCoversOrder: command.stockCoversOrder,
      };
    case "STOCK_CHECK_UNDONE":
      return {
        ...state,
        status: "Confirmed",
        stockCoversOrder: null,
        holds: [],
        resumeTo: null,
      };
    case "PO_REVISED": {
      // New figures mean a new stock check and, while the rule asks for one, a
      // new sales approval: the old answers were given on the old PO.
      const rest = { ...state };
      delete rest.salesApprovedByUserId;
      return {
        ...rest,
        status: "Confirmed",
        stockCoversOrder: null,
        // Only the short-stock hold gets this far; the revised PO answers it.
        holds: [],
        resumeTo: null,
        prepaymentDue: command.prepaymentDue,
        orderTotal: command.total,
        poVersionNo: command.poVersionNo,
        // A new check starts with no SPR on it.
        sprRaised: false,
        ...(state.salesApproved === undefined ? {} : { salesApproved: false }),
      };
    }
    case "SPR_RAISED":
      return { ...state, status: "AwaitingSpr", sprRaised: true };
    case "SPR_RAISE_WITHDRAWN":
      return { ...state, status: "StockChecked", sprRaised: false };
    case "HOLD_RAISED":
      return {
        ...state,
        status: "OnHold",
        holds: [...state.holds, holdKeyOf(command)],
        // A second hold must not overwrite where the order first came from.
        resumeTo: state.resumeTo ?? state.status,
      };
    case "HOLD_CLEARED": {
      const key = holdKeyOf(command);
      const holds = state.holds.filter((hold) => hold !== key);
      if (holds.length > 0) return { ...state, holds };
      return {
        ...state,
        status: state.resumeTo ?? state.status,
        holds,
        resumeTo: null,
      };
    }
    case "CANCELLED":
      return {
        ...state,
        status: "Cancelled",
        holds: [],
        resumeTo: null,
        // Read before the holds go: a held order stopped where it was held.
        cancelled: {
          atStep: currentStepOf(state, rules),
          reason: command.reason.trim(),
        },
      };
    case "SALES_APPROVED":
      return {
        ...state,
        salesApproved: true,
        salesApprovedByUserId: command.byUserId,
      };
    case "SALES_APPROVAL_UNDONE": {
      // The approver goes with the approval, so the next one is recorded afresh.
      const rest = { ...state };
      delete rest.salesApprovedByUserId;
      return { ...rest, salesApproved: false };
    }
    // Back to where the PI was sent from: a short order had its SPR approved.
    case "PI_SEND_UNDONE":
      return {
        ...state,
        status:
          state.stockCoversOrder === false ? "SprApproved" : "StockChecked",
      };
    case "PACKING_UNDONE":
      return {
        ...state,
        status: state.prepaymentDue === null ? "AwaitingPayment" : "Paid",
      };
    default:
      return {
        ...state,
        status: transition.to === RESUME ? state.status : transition.to,
      };
  }
}

function reasonOf(command: OrderCommand): string | null {
  switch (command.type) {
    case "SPR_REJECTED":
    case "HOLD_RAISED":
    case "CANCELLED":
      return command.reason.trim();
    default:
      return null;
  }
}

/** The person a system actor acted for, kept in the event so the trail can name them. */
function withPerson(
  data: Readonly<Record<string, string>> | null,
  actor: OrderActor,
): Readonly<Record<string, string>> | null {
  if (actor.kind !== "system" || !actor.onBehalfOf) return data;
  return {
    ...data,
    onBehalfOfUserId: actor.onBehalfOf.userId,
    onBehalfOfName: actor.onBehalfOf.name,
  };
}

function dataOf(
  command: OrderCommand,
  state: OrderSnapshot,
): Readonly<Record<string, string>> | null {
  switch (command.type) {
    case "PO_REVISED":
      return {
        poVersionNo: String(command.poVersionNo),
        supersedesPoVersionNo: String(poVersionOf(state)),
      };
    case "PAYMENT_CONFIRMED":
      return { paymentType: command.paymentType, amount: command.amount };
    case "HOLD_RAISED":
    case "HOLD_CLEARED":
      return command.ref
        ? { source: command.source, ref: command.ref }
        : { source: command.source };
    case "STOCK_CHECKED":
      return { stockCoversOrder: String(command.stockCoversOrder) };
    default:
      return null;
  }
}
