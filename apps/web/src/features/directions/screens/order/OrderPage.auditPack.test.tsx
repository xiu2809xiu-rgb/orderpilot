import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Role } from "@orderpilot/shared";
import i18n from "@/i18n";
import { useSessionStore } from "@/stores/session";
import { sessionFor } from "@/test/fixtures";
import { must } from "@/test/must";
import {
  loadNamespaces,
  nth,
  renderAt,
  SPECS,
  stubApi,
  type OrderSpec,
} from "../orders/ordersTestKit";
import { OrderPage } from "./OrderPage";

const SAMPLE = nth(SPECS, 0);
const entered = (state: NonNullable<OrderSpec["entered"]>): OrderSpec => ({
  ...SAMPLE,
  orderNo: "SO-20261231-0001",
  entered: state,
});

beforeAll(async () => {
  await loadNamespaces();
  await i18n.loadNamespaces(["audit-packs", "form"]);
  // The first press fetches the dialog. Loaded here, so that a slow disk is
  // not taken for a fault.
  await import("@/features/audit-packs/AuditPackDialog");
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** The Documents tab of an order as a role sees it, and what the page asked for. */
async function openDocuments(spec: OrderSpec, role: Role) {
  useSessionStore.setState({ status: "active", session: sessionFor(role) });
  const calls = stubApi({ specs: [spec] });
  renderAt(
    <OrderPage orderNo={spec.orderNo} />,
    `/orders/${spec.orderNo}?tab=documents`,
  );
  const panel = await screen.findByRole("tabpanel", { name: /^Documents/ });
  return { calls, panel };
}
const button = () => screen.queryByRole("button", { name: "Audit pack" });

describe("the audit pack of an order", () => {
  it.each([
    ["a sample order", SAMPLE, "SUPPORT"],
    ["a sample order", SAMPLE, "FINANCE"],
    ["an order entered here", entered("submitted"), "SUPPORT"],
  ] as const)(
    "stands beside the open Documents tab of %s for a role that may make one",
    async (_, spec, role) => {
      const { calls } = await openDocuments(spec, role);
      await userEvent.click(must(button()));
      expect(
        await screen.findByRole("dialog", {
          name: `Audit pack of ${spec.orderNo}`,
        }),
      ).toBeVisible();
      expect(calls).toContain(
        `GET /api/v1/audit-packs/contents?kind=order&value=${spec.orderNo}`,
      );
    },
  );

  it.each([
    ["to a role that may not make one", SAMPLE, "WAREHOUSE"],
    // The server makes no pack of an order that nobody has submitted. A draft
    // has this page only for a role that cannot edit it.
    ["on a draft", entered("draft"), "FINANCE"],
    ["on a void order", entered("void"), "SUPPORT"],
  ] as const)("is not offered %s", async (_, spec, role) => {
    const { panel } = await openDocuments(spec, role);
    expect(within(panel).getByText("Customer PO")).toBeVisible();
    expect(button()).toBeNull();
  });

  it("goes when another tab is opened", async () => {
    await openDocuments(SAMPLE, "SUPPORT");
    expect(button()).toBeVisible();
    await userEvent.click(screen.getByRole("tab", { name: /^Lines/ }));
    await screen.findByRole("tabpanel", { name: /^Lines/ });
    expect(button()).toBeNull();
  });
});
