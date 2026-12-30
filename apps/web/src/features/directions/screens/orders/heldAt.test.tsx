import type { OrderTimeline, SalesOrderDetail } from "@orderpilot/shared";
import { render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import i18n from "@/i18n";
import { stageFactsOf } from "../order/stageFacts";
import { HeldAtCell } from "./HeldAtCell";
import { ALL_DONE, type OrderRow } from "./orderRow";
import { loadNamespaces, makeRow } from "./ordersTestKit";
import { peekLead } from "./peek/peekLead";

// Who holds an order is said in three places: the list's cell, the sentence of
// the side panel and the page. Each state of an order is listed once, with the
// word the cell and the page say; the sentence names the same team, and names
// nobody where they say "Nobody" or "Not set".

beforeAll(loadNamespaces);
afterEach(() => {
  vi.unstubAllGlobals();
});

const none = {
  status: null,
  ownerRole: null,
  step: null,
  overdue: null,
} as const;

interface State {
  name: string;
  row: OrderRow;
  /** The same order as the page reads it. */
  found: Pick<SalesOrderDetail, "source" | "captureState" | "workflowStatus"> &
    Partial<Pick<SalesOrderDetail, "workflowOwnerRole">>;
  /** The tracker's timeline, for the orders the tracker knows. */
  order?: Pick<OrderTimeline, "ownerRole" | "status">;
  word: string;
}

const STATES: State[] = [
  {
    name: "a sample with a step",
    row: makeRow(),
    found: {
      source: "sample",
      captureState: null,
      workflowStatus: "Waiting for payment",
    },
    order: {
      ownerRole: "FINANCE",
      status: { code: "sample-awaiting-payment", label: "Waiting for payment" },
    },
    word: "Finance",
  },
  {
    name: "a sample with none",
    row: makeRow({ ...none, workflowStatus: null }),
    found: { source: "sample", captureState: null, workflowStatus: null },
    word: "Not set",
  },
  {
    name: "a draft",
    row: makeRow({
      ...none,
      source: "stored",
      captureState: "draft",
      workflowStatus: null,
    }),
    found: { source: "stored", captureState: "draft", workflowStatus: null },
    word: "Not set",
  },
  {
    name: "a void order",
    row: makeRow({
      ...none,
      source: "stored",
      captureState: "void",
      workflowStatus: null,
    }),
    found: { source: "stored", captureState: "void", workflowStatus: null },
    word: "Not set",
  },
  {
    name: "a typed-in order that no team holds",
    row: makeRow({
      ...none,
      source: "stored",
      captureState: "submitted",
      workflowStatus: null,
    }),
    found: {
      source: "stored",
      captureState: "submitted",
      workflowStatus: null,
    },
    word: "Nobody",
  },
  {
    name: "a stored order that a team holds",
    row: makeRow({
      ...none,
      source: "stored",
      captureState: "submitted",
      workflowStatus: "Waiting for payment",
      ownerRole: "FINANCE",
    }),
    found: {
      source: "stored",
      captureState: "submitted",
      workflowStatus: "Waiting for payment",
      workflowOwnerRole: "FINANCE",
    },
    word: "Finance",
  },
  {
    name: "a stored order that was cancelled",
    row: makeRow({
      ...none,
      source: "stored",
      captureState: "submitted",
      workflowStatus: "Cancelled",
    }),
    found: {
      source: "stored",
      captureState: "submitted",
      workflowStatus: "Cancelled",
      workflowOwnerRole: null,
    },
    word: "Nobody",
  },
];

const roleLabel = (role: string) => i18n.t(`common:roles.${role}`);
const names = STATES.map((state) => [state.name, state] as const);

describe("Held at in the list's cell", () => {
  it.each(names)("says the same word for %s", (_name, state) => {
    render(<HeldAtCell row={state.row} roleLabel={roleLabel} />);
    expect(screen.getByText(state.word)).toBeVisible();
  });

  it("says Done for an order with every step done", () => {
    render(
      <HeldAtCell
        row={makeRow({ step: ALL_DONE, ownerRole: "SUPPORT" })}
        roleLabel={roleLabel}
      />,
    );
    expect(screen.getByText("Done")).toBeVisible();
  });
});

describe("who holds it, in the side panel's sentence", () => {
  const t = i18n.getFixedT("en", "directions-orders");
  const teamIn = (row: OrderRow) =>
    /waiting on (.+)$/i.exec(peekLead(row, t, roleLabel).sentence)?.[1] ?? null;

  it.each(names)("is the same for %s", (_name, state) => {
    const nobody = state.word === "Nobody" || state.word === "Not set";
    expect(teamIn(state.row)).toBe(nobody ? null : state.word);
  });

  it("is no team for an order with every step done", () => {
    expect(
      teamIn(makeRow({ step: ALL_DONE, ownerRole: "SUPPORT" })),
    ).toBeNull();
  });
});

describe("Held at on the page", () => {
  const t = i18n.getFixedT("en", "directions-orders");
  const tc = i18n.getFixedT("en", "common");

  it.each(names)("says the same word for %s", (_name, state) => {
    const facts = stageFactsOf({
      t,
      tc,
      order: state.order as OrderTimeline | undefined,
      found: state.found as SalesOrderDetail,
    });
    expect(facts.heldAt).toBe(state.word);
  });
});
