import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeAll, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { must } from "@/test/must";
import { STOCK_ANSWER } from "../../data/index";
import { availableNow, grouped, stockFacts, trendFacts } from "../sparkFacts";
import { StockAnswerParts } from "./StockAnswer";
import { TrendAnswerParts, trendSentence } from "./TrendAnswerParts";

// The scripted answers' parts (the stock table, the sales chart, the draft
// reply) are not used by the live panel: Spark's answers come from the API.
// They are kept for the parts that server-built answers will bring back, and
// these tests keep them working on their own.

beforeAll(async () => {
  await i18n.loadNamespaces(["directions-spark", "directions-parts"]);
});

describe("the stock answer's parts", () => {
  it("draws the table, a source chip and a draft reply from the data", () => {
    render(
      <MemoryRouter>
        <StockAnswerParts facts={stockFacts()} />
      </MemoryRouter>,
    );
    const item = must(STOCK_ANSWER.items[0]);
    const table = screen.getByRole("table", { name: "HP monitors in stock" });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((cell) => cell.textContent),
    ).toEqual([
      "Item and part number",
      "On hand",
      "On sales orders",
      "On purchase orders",
      "Available",
    ]);
    // On hand, on sales orders, on purchase orders, then Available: the same order as the words.
    expect(
      within(table)
        .getAllByRole("cell")
        .map((cell) => cell.textContent),
    ).toEqual(["880", "6", "146", "1,020"]);
    expect(within(table).getByRole("rowheader").textContent).toContain(
      item.partNumber,
    );
    const source = screen.getByRole("link", { name: /^I-0025/ });
    expect(source).toHaveAttribute("href", "/master-data/items/I-0025");
    expect(source).toHaveAccessibleDescription(
      "Open item I-0025 in master data",
    );
    // The draft quotes what is here now, and names the 146 as due.
    const facts = stockFacts();
    const now = grouped(facts.only ? availableNow(facts.only) : 0);
    const due = grouped(facts.totals.onPurchaseOrders);
    const body = screen.getByRole("textbox", { name: "Message" });
    expect((body as HTMLTextAreaElement).value).toContain(
      `We can ship ${now} now. A further ${due} are due on purchase orders.`,
    );
    expect(screen.getByRole("button", { name: "Copy draft" })).toBeVisible();
    // Spark drafts and never sends.
    expect(screen.queryByRole("button", { name: /^send$/i })).toBeNull();
  });

  it("lets a person edit the draft before copying it", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <StockAnswerParts facts={stockFacts()} />
      </MemoryRouter>,
    );
    const subject = screen.getByRole("textbox", { name: "Subject" });
    expect(subject).toHaveValue("Stock of HP Monitor 24-inch");
    await user.clear(subject);
    await user.type(subject, "Monitor stock");
    expect(subject).toHaveValue("Monitor stock");
  });

  it("gives each answer's source chip a description id of its own", () => {
    render(
      <MemoryRouter>
        <StockAnswerParts facts={stockFacts()} />
        <StockAnswerParts facts={stockFacts()} />
      </MemoryRouter>,
    );
    // Both show the same chips, so a bare item number as the id would be on the
    // page twice and the second chip would read the first's span.
    const chips = screen.getAllByRole("link", { name: /^I-0025/ });
    expect(chips).toHaveLength(2);
    const ids = chips.map((chip) => chip.getAttribute("aria-describedby"));
    expect(ids[0]).toBeTruthy();
    expect(ids[0]).not.toBe(ids[1]);
    chips.forEach((chip, index) => {
      expect(
        document.querySelectorAll(`[id="${ids[index] ?? ""}"]`),
      ).toHaveLength(1);
      expect(chip).toHaveAccessibleDescription(
        "Open item I-0025 in master data",
      );
    });
  });
});

describe("the sales answer's parts", () => {
  it("draws the chart and the same figures as a table", async () => {
    const user = userEvent.setup();
    const facts = trendFacts();
    render(
      <MemoryRouter>
        <TrendAnswerParts facts={facts} />
      </MemoryRouter>,
    );
    expect(
      screen.getByRole("img", { name: /Sales by month in USD millions/ }),
    ).toBeVisible();
    expect(
      trendSentence(
        (key: string, options?: Record<string, unknown>) =>
          i18n.t(`directions-spark:${key}`, options ?? {}),
        facts,
      ),
    ).toMatch(/came to USD 172\.4 million, 4\.1 percent higher/);
    // There is no dashboard of this chart, so the answer offers no way to one.
    expect(
      screen.queryByRole("link", { name: "Open in dashboard" }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Open in dashboard" }),
    ).toBeNull();
    await user.click(screen.getByRole("button", { name: "Show as a table" }));
    const table = screen.getByRole("table", {
      name: "Sales by month in USD millions",
    });
    // 12 months seen, 6 forecast, and the header row.
    expect(within(table).getAllByRole("row")).toHaveLength(19);
    expect(within(table).getAllByText("Forecast")).toHaveLength(6);
  });
});
