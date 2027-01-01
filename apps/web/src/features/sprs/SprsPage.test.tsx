import { SPR_STATES, type Role } from "@orderpilot/shared";
import { onlineManager } from "@tanstack/react-query";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { PHONE } from "@/components/common/data-table/cells";
import i18n from "@/i18n";
import { listCountQuery } from "@/lib/useListCount";
import { axeViolations } from "@/test/axe";
import { choose, rowsOf } from "@/test/choose";
import { errorBody, sessionWithout } from "@/test/fixtures";
import { headBlocks } from "@/test/headBlocks";
import { held } from "@/test/held";
import { must } from "@/test/must";
import { server } from "@/test/server";
import { WAITING_SPRS_API } from "./addresses";
import {
  answer,
  DRAFT,
  EVERY_STATE,
  LIST,
  MASKED,
  newClient,
  NUMBER,
  offer,
  PAGE_WORDS,
  renderSprs,
  rowOf,
  sprPage,
  sprRow,
  whereItIs,
} from "./sprsTestKit";

beforeAll(async () => {
  await i18n.loadNamespaces(PAGE_WORDS);
});

beforeEach(() => {
  offer();
});

afterEach(() => {
  // The columns that a test chose.
  localStorage.clear();
  onlineManager.setOnline(true);
});

const headings = () =>
  screen.getAllByRole("columnheader").map((head) => head.textContent);
const cellsOf = async (n: number) =>
  within(await rowOf(n))
    .getAllByRole("cell")
    .map((cell) => cell.textContent);

describe("the SPR list", () => {
  it("says of each SPR what it asks for, where it stands, who holds it and since when", async () => {
    answer(EVERY_STATE);
    const view = renderSprs();
    const rest = ["18", "USD 1,980.00", "12 Jan 2027", ""];
    const item = "Asus Monitor 24-inchI-0064";
    expect(await cellsOf(1)).toEqual([
      NUMBER(1),
      item,
      "Waiting for approvalManagement approver since 20 Dec 2026",
      ...rest,
    ]);
    const standings = [];
    for (const n of [2, 3, 4, 5]) standings.push((await cellsOf(n))[2]);
    expect(standings).toEqual([
      "SuggestedProduct manager since 21 Dec 2026",
      "RejectedProduct manager since 22 Dec 2026",
      // Who still has to place its vendor PO.
      "ApprovedProduct manager since 23 Dec 2026",
      "OrderedPO-0033",
    ]);
    expect(headings()).toEqual([
      "SPR",
      "Item",
      "Status",
      "Quantity",
      "Amount",
      "Needed by",
      "Row actions",
    ]);
    expect(await axeViolations(view.container)).toEqual([]);
  });

  it("leaves the order to the server until a person sorts it", async () => {
    const asked = answer(EVERY_STATE);
    renderSprs();
    await rowOf(1);
    expect(asked.map((each) => each.toString())).toEqual([
      "page=1&pageSize=25",
    ]);
    await userEvent.click(screen.getByRole("button", { name: "Needed by" }));
    await waitFor(() => {
      expect(asked.at(-1)?.get("sort")).toBe("needBy");
    });
    expect(asked.at(-1)?.get("direction")).toBe("asc");
  });

  it("keeps its rows on the screen until the next ones are there", async () => {
    answer(EVERY_STATE);
    renderSprs();
    await rowOf(1);
    const next = held();
    server.use(
      http.get(LIST, async () => {
        await next.promise;
        return HttpResponse.json(sprPage([sprRow(9)]));
      }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Needed by" }));
    await waitFor(() => {
      expect(whereItIs()).toHaveTextContent("sort=needBy");
    });
    expect(screen.getByRole("link", { name: NUMBER(1) })).toBeVisible();
    next.release();
    expect(await rowOf(9)).toBeVisible();
    expect(screen.queryByRole("link", { name: NUMBER(1) })).toBeNull();
  });

  it("counts the stored ones and names the samples beside them", async () => {
    answer(EVERY_STATE, { total: 49, samples: 46 });
    renderSprs();
    expect(headBlocks()).toHaveLength(2);
    await rowOf(1);
    const head = must(document.querySelector<HTMLElement>(".dx-page-head"));
    expect(within(head).getByRole("heading", { name: "SPRs" })).toBeVisible();
    expect(within(head).getByText("3")).toBeVisible();
    expect(within(head).getByText("46 samples")).toBeVisible();
    expect(screen.getByText("Showing 1 to 25 of 49")).toBeVisible();
  });

  it("opens an SPR from its number and from its row", async () => {
    answer([sprRow(1)]);
    renderSprs();
    const row = await rowOf(1);
    expect(within(row).getByRole("link")).toHaveAttribute(
      "href",
      `/sprs/${NUMBER(1)}`,
    );
    await userEvent.click(within(row).getByText("Waiting for approval"));
    await waitFor(() => {
      expect(whereItIs()).toHaveTextContent(`/sprs/${NUMBER(1)}`);
    });
  });

  it("shows a draft and a void one with no way in: neither has a page yet", async () => {
    answer([
      DRAFT,
      { ...DRAFT, recordNo: "SPR-20270101-0002", state: "void", held: null },
      sprRow(1),
    ]);
    const view = renderSprs();
    // The one below them has its menu, so they are without one on purpose.
    const ordinary = await rowOf(1);
    expect(within(ordinary).getByRole("button")).toBeVisible();
    for (const [recordNo, standing] of [
      [DRAFT.recordNo, "DraftProduct manager since 1 Jan 2027"],
      ["SPR-20270101-0002", "Void"],
    ] as const) {
      const row = must(screen.getByText(recordNo).closest("tr"));
      expect(
        within(row)
          .getAllByRole("cell")
          .map((cell) => cell.textContent),
      ).toEqual([
        recordNo,
        "Asus Monitor 24-inchI-0064",
        standing,
        "18",
        "USD 1,980.00",
        "",
        "",
      ]);
      expect(within(row).queryByRole("link")).toBeNull();
      expect(within(row).queryByRole("button")).toBeNull();
      await userEvent.click(within(row).getByText("18"));
      expect(whereItIs()).toHaveTextContent(/^\/sprs$/);
    }
    expect(await axeViolations(view.container)).toEqual([]);
  });

  it("goes by the number of an item that master data has no words for", async () => {
    answer([
      sprRow(1, {
        item: {
          no: "I-0999",
          description: null,
          partNumber: null,
          brand: null,
        },
      }),
    ]);
    renderSprs();
    expect((await cellsOf(1))[1]).toBe("I-0999");
  });

  it("says of a chosen column what it holds, a vendor by its number when it has no name", async () => {
    answer([
      sprRow(1, { currencyCode: "SGD" }),
      sprRow(2, {
        state: "suggested",
        vendor: { no: "V-0099", name: null },
        requestedBy: null,
        requestedAt: null,
      }),
    ]);
    renderSprs();
    await rowOf(1);
    await userEvent.click(screen.getByRole("button", { name: "Columns" }));
    for (const name of ["Vendor", "Brand", "Requested by", "Requested on"])
      await userEvent.click(await screen.findByRole("checkbox", { name }));
    await userEvent.keyboard("{Escape}");
    await waitFor(() => {
      expect(headings()).toHaveLength(11);
    });
    expect((await cellsOf(1)).slice(4, -1)).toEqual([
      "SGD 1,980.00",
      "12 Jan 2027",
      "Harbour Supply",
      "Asus",
      "Priya Nair",
      "19 Dec 2026",
    ]);
    // A long name is cut, so the whole of it is there to point at.
    expect(screen.getByTitle("Harbour Supply")).toBeVisible();
    // Nobody has asked for a suggested one yet.
    expect((await cellsOf(2)).slice(6, -1)).toEqual(["V-0099", "Asus", "", ""]);
  });
});

describe("the SPR list on a phone", () => {
  let onPhone = true;
  const changed = new Set<() => void>();
  /** Makes the window narrow or wide while the page is open. */
  const turn = (narrow: boolean) => {
    onPhone = narrow;
    act(() => {
      for (const tell of changed) tell();
    });
  };

  beforeEach(() => {
    onPhone = true;
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: onPhone && query === PHONE,
      media: query,
      addEventListener: (_: string, tell: () => void) => changed.add(tell),
      removeEventListener: (_: string, tell: () => void) =>
        changed.delete(tell),
    }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("says in one cell which SPR it is, for what and where it stands, and has no column beside it", async () => {
    answer(EVERY_STATE);
    const view = renderSprs();
    expect((await cellsOf(1))[0]).toBe(
      `${NUMBER(1)}Asus Monitor 24-inchI-0064Waiting for approvalManagement approver since 20 Dec 2026`,
    );
    // Those of the item and the status are in that one cell, and hidden by style.
    expect(headings()).toEqual(["SPR", "Item", "Status", "Row actions"]);
    expect(await axeViolations(view.container)).toEqual([]);
  });

  it("has its other columns back once the window is wide", async () => {
    answer(EVERY_STATE);
    renderSprs();
    await rowOf(1);
    expect(headings()).not.toContain("Needed by");
    turn(false);
    expect(headings()).toEqual([
      "SPR",
      "Item",
      "Status",
      "Quantity",
      "Amount",
      "Needed by",
      "Row actions",
    ]);
  });

  it("does not take over the columns that were chosen in a wide window, and leaves them there", async () => {
    onPhone = false;
    answer(EVERY_STATE);
    renderSprs();
    await rowOf(1);
    await userEvent.click(screen.getByRole("button", { name: "Columns" }));
    await userEvent.click(
      await screen.findByRole("checkbox", { name: "Vendor" }),
    );
    await userEvent.keyboard("{Escape}");
    await waitFor(() => {
      expect(headings()).toContain("Vendor");
    });
    turn(true);
    expect(headings()).toEqual(["SPR", "Item", "Status", "Row actions"]);
    turn(false);
    expect(headings()).toContain("Vendor");
  });

  it("shows the quantity as well when it is chosen under Columns", async () => {
    answer(EVERY_STATE);
    renderSprs();
    await rowOf(1);
    await userEvent.click(screen.getByRole("button", { name: "Columns" }));
    const box = await screen.findByRole("checkbox", { name: "Quantity" });
    expect(box).not.toBeChecked();
    await userEvent.click(box);
    await userEvent.keyboard("{Escape}");
    await waitFor(() => {
      expect(headings()).toContain("Quantity");
    });
    expect(await cellsOf(1)).toContain("18");
  });
});

describe("an amount that a role may not see", () => {
  const hidden = EVERY_STATE.map((row) => ({ ...row, amount: MASKED }));

  it("is said to be hidden once, in the head, and cannot be sorted by", async () => {
    answer(hidden);
    const view = renderSprs("/sprs", "SUPPORT");
    const row = await rowOf(1);
    expect(within(row).getByText("Hidden for your role")).toBeInTheDocument();
    const head = screen.getByRole("columnheader", { name: /^Amount/ });
    expect(within(head).queryByRole("button", { name: "Amount" })).toBeNull();
    await userEvent.click(
      within(head).getByRole("button", { name: "Why is Amount hidden?" }),
    );
    expect(
      await screen.findByText(
        "Prices are hidden unless your role works with pricing.",
      ),
    ).toBeVisible();
    expect(await axeViolations(view.container)).toEqual([]);
  });

  it("is not the order of the list, whatever the address says", async () => {
    const asked = answer(hidden);
    renderSprs("/sprs?sort=amount&direction=desc", "SUPPORT");
    await rowOf(1);
    await waitFor(() => {
      expect(asked.at(-1)?.has("sort")).toBe(false);
    });
    expect(
      screen.getByRole("columnheader", { name: /^Amount/ }),
    ).not.toHaveAttribute("aria-sort");
  });

  it("leaves every other column to sort by", async () => {
    const asked = answer(hidden);
    renderSprs("/sprs?sort=needBy&direction=desc", "SUPPORT");
    await screen.findByRole("button", { name: "Why is Amount hidden?" });
    expect(
      screen.getByRole("columnheader", { name: "Needed by" }),
    ).toHaveAttribute("aria-sort", "descending");
    expect(asked.map((each) => each.get("sort"))).toEqual(["needBy"]);
  });

  it("is an order of the list for a role that sees it", async () => {
    const asked = answer(EVERY_STATE);
    renderSprs();
    await rowOf(1);
    await userEvent.click(screen.getByRole("button", { name: "Amount" }));
    await waitFor(() => {
      expect(asked.at(-1)?.get("sort")).toBe("amount");
    });
    expect(
      screen.getByRole("columnheader", { name: "Amount" }),
    ).toHaveAttribute("aria-sort", "ascending");
  });

  it("stays said to be hidden while a search finds nothing", async () => {
    server.use(
      http.get(LIST, ({ request }) =>
        HttpResponse.json(
          sprPage(
            new URL(request.url).searchParams.has("search") ? [] : hidden,
          ),
        ),
      ),
    );
    renderSprs("/sprs", "AUDITOR");
    await rowOf(1);
    await userEvent.type(screen.getByRole("searchbox"), "nothing");
    expect(await screen.findByText("No results match")).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Why is Amount hidden?" }),
    ).toBeVisible();
  });
});

describe("the filters of the SPR list", () => {
  it("offers the statuses in the bar, and asks the server for the one picked", async () => {
    const asked = answer(EVERY_STATE);
    renderSprs("/sprs?page=2");
    await rowOf(1);
    const field = screen.getByRole("combobox", { name: "Status" });
    expect(await rowsOf(userEvent, field)).toEqual([
      "Any status",
      "Suggested",
      "Waiting for approval",
      "Rejected",
      "Approved",
      "Ordered",
    ]);
    await userEvent.click(screen.getByRole("option", { name: "Rejected" }));
    await waitFor(() => {
      expect(asked.at(-1)?.get("state")).toBe("rejected");
    });
    expect(asked.at(-1)?.get("page")).toBe("1");
    expect(whereItIs()).toHaveTextContent("/sprs?state=rejected");
    // The two that are missing are a draft and a void one, which no screen makes yet (#156).
    expect(SPR_STATES).toHaveLength(7);
  });

  it("keeps the brands and the vendors under More filters", async () => {
    const asked = answer(EVERY_STATE);
    renderSprs();
    await rowOf(1);
    const more = await screen.findByRole("button", { name: "More filters" });
    for (const name of ["Brand", "Vendor"])
      expect(screen.queryByRole("combobox", { name })).toBeNull();
    await userEvent.click(more);
    const vendor = await screen.findByRole("combobox", { name: "Vendor" });
    expect(await rowsOf(userEvent, vendor)).toEqual([
      "All vendors",
      "Harbour Supply",
    ]);
    await userEvent.click(
      screen.getByRole("option", { name: "Harbour Supply" }),
    );
    await waitFor(() => {
      expect(asked.at(-1)?.get("vendorNo")).toBe("V-0003");
    });
    const brand = screen.getByRole("combobox", { name: "Brand" });
    expect(await rowsOf(userEvent, brand)).toEqual([
      "All brands",
      "Asus",
      "Lenovo",
    ]);
    await userEvent.click(screen.getByRole("option", { name: "Lenovo" }));
    await waitFor(() => {
      expect(asked.at(-1)?.get("brand")).toBe("Lenovo");
    });
    expect(asked.at(-1)?.get("vendorNo")).toBe("V-0003");
    expect(await screen.findByText("Vendor: Harbour Supply")).toBeVisible();
    expect(screen.getByText("Brand: Lenovo")).toBeVisible();
  });

  it("asks for no brands and vendors for somebody who may not read master data", async () => {
    answer(EVERY_STATE);
    const calls = offer();
    renderSprs("/sprs", sessionWithout("SUPPORT", "orders.read"));
    await rowOf(1);
    expect(screen.getByRole("combobox", { name: "Status" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "More filters" })).toBeNull();
    expect(calls.asked).toBe(0);
  });

  it("says what the search finds, and searches", async () => {
    const asked = answer(EVERY_STATE);
    renderSprs();
    await rowOf(1);
    const box = screen.getByRole("searchbox");
    expect(box).toHaveAttribute("placeholder", "SPR, item or vendor");
    await userEvent.type(box, "I-0064");
    await waitFor(() => {
      expect(asked.at(-1)?.get("search")).toBe("I-0064");
    });
  });
});

describe("the count that leads to the SPR list", () => {
  /** What the menu holds after the page is there. */
  async function countAfter(path: string) {
    const client = newClient();
    const { queryKey } = listCountQuery(WAITING_SPRS_API);
    client.setQueryData(queryKey, { total: 9, samples: 9 });
    answer([sprRow(1)], { total: 12, samples: 10 });
    renderSprs(path, "APPROVER", client);
    await rowOf(1);
    return client.getQueryData(queryKey);
  }

  it("is the number of the page it opens", async () => {
    expect(await countAfter("/sprs?state=with-approvers")).toEqual({
      total: 2,
      samples: 10,
    });
  });

  it.each([
    "/sprs",
    "/sprs?state=suggested",
    "/sprs?state=with-approvers&brand=Asus",
    "/sprs?state=with-approvers&search=PO",
  ])("is left alone by %s, which shows something else", async (path) => {
    expect(await countAfter(path)).toEqual({ total: 9, samples: 9 });
  });

  it("is not that of the rows before it while the connection is gone", async () => {
    const client = newClient();
    const { queryKey } = listCountQuery(WAITING_SPRS_API);
    client.setQueryData(queryKey, { total: 9, samples: 9 });
    answer([sprRow(1)], { total: 12, samples: 10 });
    renderSprs("/sprs", "APPROVER", client);
    await rowOf(1);
    onlineManager.setOnline(false);
    await choose(
      userEvent,
      screen.getByRole("combobox", { name: "Status" }),
      "Waiting for approval",
    );
    await waitFor(() => {
      expect(whereItIs()).toHaveTextContent("/sprs?state=with-approvers");
    });
    expect(client.getQueryData(queryKey)).toEqual({ total: 9, samples: 9 });
  });
});

describe("the states of the SPR list", () => {
  it("shows the shape of the rows while they are on their way", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.get(LIST, async () => {
        await gate;
        return HttpResponse.json(sprPage([sprRow(1)]));
      }),
    );
    renderSprs();
    expect(await screen.findByRole("table")).toHaveAttribute(
      "aria-busy",
      "true",
    );
    const grey = must(document.querySelector<HTMLTableRowElement>("tbody tr"));
    // As many lines as a cell will have. Three of the first are for a phone,
    // where the item and the status stand under the number.
    expect(
      [...grey.cells].map(
        (cell) => cell.querySelectorAll("[data-slot='skeleton']").length,
      ),
    ).toEqual([4, 2, 2, 1, 1, 1, 0]);
    release();
    expect(await rowOf(1)).toBeVisible();
  });

  it("says that there are none yet, and what brings one", async () => {
    answer([]);
    const view = renderSprs();
    expect(await screen.findByText("No SPRs yet")).toBeVisible();
    expect(
      screen.getByText(
        "An SPR appears here when a product manager raises one.",
      ),
    ).toBeVisible();
    expect(await axeViolations(view.container)).toEqual([]);
  });

  it("says so when the filters leave none, and clears them", async () => {
    answer([]);
    renderSprs("/sprs?state=rejected");
    expect(await screen.findByText("No results match")).toBeVisible();
    answer(EVERY_STATE);
    await userEvent.click(
      screen.getByRole("button", { name: "Clear search and filters" }),
    );
    expect(await rowOf(1)).toBeVisible();
    expect(whereItIs()).toHaveTextContent(/^\/sprs$/);
  });

  it("shows an error with its trace id, and asks again on Try again", async () => {
    server.use(
      http.get(LIST, () =>
        HttpResponse.json(errorBody("INTERNAL_ERROR", "trace-sprs-1"), {
          status: 500,
        }),
      ),
    );
    const view = renderSprs();
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText("trace-sprs-1")).toBeInTheDocument();
    expect(await axeViolations(view.container)).toEqual([]);
    answer(EVERY_STATE);
    await userEvent.click(
      within(alert).getByRole("button", { name: "Try again" }),
    );
    expect(await rowOf(1)).toBeVisible();
  });

  it("says permission denied when the server refuses", async () => {
    server.use(
      http.get(LIST, () =>
        HttpResponse.json(errorBody("FORBIDDEN"), { status: 403 }),
      ),
    );
    renderSprs();
    expect(
      await screen.findByText("You do not have access to this"),
    ).toBeVisible();
  });
});

describe("what a person can do with the SPR list", () => {
  /** What the menu that is open offers. */
  const offered = async () =>
    within(await screen.findByRole("menu"))
      .getAllByRole("menuitem")
      .map((item) => item.textContent);

  it.each<Role>([
    "PRODUCT_MANAGER",
    "APPROVER",
    "SUPPORT",
    "MANAGEMENT",
    "AUDITOR",
  ])("%s exports and prints it, and changes nothing", async (role) => {
    answer(EVERY_STATE);
    renderSprs("/sprs", role);
    await rowOf(1);
    await userEvent.click(screen.getByRole("button", { name: "More" }));
    expect(await offered()).toEqual([
      "Export as CSV",
      "Export as Excel",
      "Print",
    ]);
    await userEvent.keyboard("{Escape}");
    await userEvent.click(
      screen.getByRole("button", { name: `Actions for ${NUMBER(1)}` }),
    );
    expect(await offered()).toEqual(["View"]);
  });
});
