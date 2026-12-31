import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it } from "vitest";
import {
  loadPackWords,
  servePackContents,
} from "@/features/audit-packs/packTestKit";
import {
  getMasterDataCustomerMockHandler,
  getMasterDataVendorMockHandler,
} from "@/lib/api/generated/endpoints/master-data/master-data.msw";
import { must } from "@/test/must";
import { server } from "@/test/server";
import {
  customerRecord,
  load,
  renderAt,
  vendorRecord,
} from "./masterDataTestKit";

beforeAll(async () => {
  await load();
  await loadPackWords();
  // The first press fetches the dialog. Loaded here, so that a slow disk is
  // not taken for a fault.
  await import("@/features/audit-packs/AuditPackDialog");
});

/** The names of what stands on the right of a page's head, in their order. */
async function headOf() {
  await screen.findByRole("heading", { level: 1 });
  const buttons = document.querySelector<HTMLElement>(".dx-page-actions");
  return buttons
    ? [...buttons.children].map((button) => button.textContent)
    : [];
}

describe("the audit pack of a customer", () => {
  const PATH = "/master-data/customers/C-0003";

  it("stands beside New order, or alone for a role that starts none", async () => {
    server.use(getMasterDataCustomerMockHandler(customerRecord()));
    const support = renderAt(PATH, "SUPPORT");
    const [pack, order, ...rest] = await headOf();
    expect(pack).toBe("Audit pack");
    expect(must(order)).toContain("New order");
    expect(rest).toEqual([]);
    support.unmount();

    renderAt(PATH, "FINANCE");
    expect(await headOf()).toEqual(["Audit pack"]);
  });

  it("is of that customer, by its number", async () => {
    server.use(getMasterDataCustomerMockHandler(customerRecord()));
    const asked = servePackContents();
    renderAt(PATH, "FINANCE");
    await userEvent.click(
      await screen.findByRole("button", { name: "Audit pack" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Audit pack of Synthetic Traders",
    });
    expect(await within(dialog).findByText("4 papers, 1 order")).toBeVisible();
    expect(asked).toEqual(["customer C-0003"]);
  });

  it("is not offered to a role that may not make one", async () => {
    server.use(getMasterDataCustomerMockHandler(customerRecord()));
    renderAt(PATH, "WAREHOUSE");
    expect(await headOf()).toEqual([]);
  });
});

describe("the audit pack of a vendor", () => {
  const PATH = "/master-data/vendors/V-0001";

  it("is of that vendor, by its number", async () => {
    server.use(getMasterDataVendorMockHandler(vendorRecord()));
    const asked = servePackContents({ orders: 0 });
    renderAt(PATH, "SUPPORT");
    expect(await headOf()).toEqual(["Audit pack"]);
    await userEvent.click(screen.getByRole("button", { name: "Audit pack" }));
    const dialog = await screen.findByRole("dialog", {
      name: "Audit pack of Synthetic Vendor One",
    });
    expect(await within(dialog).findByText("4 papers")).toBeVisible();
    expect(asked).toEqual(["vendor V-0001"]);
  });

  it("is not offered to a role that may not make one", async () => {
    server.use(getMasterDataVendorMockHandler(vendorRecord()));
    renderAt(PATH, "WAREHOUSE");
    expect(await headOf()).toEqual([]);
  });
});
