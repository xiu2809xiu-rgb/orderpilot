import { screen, within } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { beforeAll, describe, expect, it } from "vitest";
import { held } from "@/test/held";
import { must } from "@/test/must";
import { server } from "@/test/server";
import {
  customerRecord,
  itemRecord,
  load,
  purchaseLine,
  renderAt,
  vendorRecord,
} from "./masterDataTestKit";

/** What a page has that another has not, read from what is drawn. */
function shapeOf(container: HTMLElement) {
  const head = must(container.querySelector(".ph-head"));
  return {
    line: head.querySelector(".dx-page-intro") !== null,
    button: head.querySelector(".dx-page-actions") !== null,
    folds: must(container.querySelector(".rec-folds")).childElementCount,
    lead: container.querySelectorAll(".rec-lead").length,
    list: container.querySelectorAll(".rec-list").length,
  };
}

/** The page while its record is on its way, and then the page itself. */
async function bothOf(
  path: string,
  route: string,
  record: object,
  role: "SUPPORT" | "FINANCE",
) {
  const gate = held();
  server.use(
    http.get(`*/api/v1/${route}`, async () => {
      await gate.promise;
      return HttpResponse.json(record);
    }),
  );
  const { container } = renderAt(path, role);
  const waiting = screen.getByRole("status");
  expect(waiting).toHaveAttribute("aria-busy", "true");
  const before = shapeOf(container);
  gate.release();
  await screen.findByRole("heading", { level: 1 });
  expect(waiting).not.toBeInTheDocument();
  return { before, after: shapeOf(container) };
}

beforeAll(load);

describe("a record's page waits in the shape it will have", () => {
  it("for a customer, with its New order button for a role that may order", async () => {
    const { before, after } = await bothOf(
      "/master-data/customers/C-0003",
      "master-data/customers/C-0003",
      customerRecord(),
      "SUPPORT",
    );
    expect(before).toEqual(after);
    expect(before).toMatchObject({ button: true, line: false, folds: 1 });
  });

  it("for a customer, without that button for a role that may not", async () => {
    const { before, after } = await bothOf(
      "/master-data/customers/C-0003",
      "master-data/customers/C-0003",
      customerRecord(),
      "FINANCE",
    );
    expect(before).toEqual(after);
    expect(before.button).toBe(false);
  });

  it("for a vendor", async () => {
    const { before, after } = await bothOf(
      "/master-data/vendors/V-0001",
      "master-data/vendors/V-0001",
      vendorRecord(),
      "SUPPORT",
    );
    expect(before).toEqual(after);
    expect(before).toMatchObject({ button: false, line: false, folds: 3 });
  });

  it("for an item with something on its way, with the line under its name", async () => {
    const { before, after } = await bothOf(
      "/master-data/items/I-0004",
      "master-data/items/I-0004",
      itemRecord({ purchaseLines: [purchaseLine()] }),
      "SUPPORT",
    );
    expect(before).toEqual(after);
    expect(before).toMatchObject({ button: false, line: true, folds: 3 });
  });

  it("names the page only once it has come", async () => {
    const { after } = await bothOf(
      "/master-data/vendors/V-0001",
      "master-data/vendors/V-0001",
      vendorRecord({ name: "Synthetic Vendor Two" }),
      "SUPPORT",
    );
    expect(after.lead).toBe(1);
    expect(
      within(must(document.querySelector(".ph-head"))).getByRole("heading"),
    ).toHaveTextContent("Synthetic Vendor Two");
  });
});
