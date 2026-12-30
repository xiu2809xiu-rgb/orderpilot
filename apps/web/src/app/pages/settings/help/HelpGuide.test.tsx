import { HELP_TOPICS, isHelpForRole, type Role } from "@orderpilot/shared";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it } from "vitest";
import { axeViolations } from "@/test/axe";
import { must } from "@/test/must";
import { SettingsPage } from "../../SettingsPage";
import { loadSettingsWords, renderSettings } from "../settingsTestKit";

beforeAll(loadSettingsWords);

const NOTHING = "The guide has no page on that.";

/** Settings at Help and words, and the card of the guide on it. */
async function guide(role: Role = "SUPPORT") {
  renderSettings(<SettingsPage />, { role, route: "/settings?section=help" });
  const card = await screen.findByRole("region", {
    name: "What do you want to do?",
  });
  return {
    card,
    field: within(card).getByRole("searchbox", {
      name: "Search the help guide",
    }),
    titles: () =>
      within(card)
        .queryAllByRole("link")
        .map((link) => link.textContent),
    said: () => within(card).getByRole("status").textContent,
  };
}

const groupOf = (card: HTMLElement, name: string) =>
  must(
    within(card).getByText(name, { selector: "summary" }).closest("details"),
  );

describe("the way into the help guide", () => {
  it("begins with one search, and every page folded away by subject", async () => {
    const { card, field } = await guide();
    expect(field).toHaveAttribute("placeholder", "Search the help guide");
    expect(within(card).getByRole("search")).toContainElement(field);
    // Nothing was looked for yet, so no empty line stands under the field.
    expect(within(card).getByRole("status")).toHaveClass("sr-only");
    // The slash key goes to it, as on a list.
    expect(field).toHaveAttribute("data-quick-search");
    const groups = Array.from(card.querySelectorAll("details"));
    expect(
      groups.map((one) => one.querySelector("summary")?.textContent),
    ).toEqual([
      "Documents",
      "Orders",
      "Tasks",
      "Look something up",
      "Spark",
      "Getting around",
      "Your account",
      "For admins",
    ]);
    expect(groups.filter((one) => one.open)).toEqual([]);
    // Each page stands in one of them.
    const links = Array.from(card.querySelectorAll("details a"));
    expect(links.map((link) => link.textContent).sort()).toEqual(
      HELP_TOPICS.map(({ title }) => title).sort(),
    );
    expect(await axeViolations(card)).toEqual([]);
  });

  it("puts a person's own work first in a group, and what other roles do under it", async () => {
    const { card } = await guide("FINANCE");
    const tasks = groupOf(card, "Tasks");
    const heading = within(tasks).getByText("For other roles");
    const [own, others] = Array.from(tasks.querySelectorAll("ul"));
    const inTasks = HELP_TOPICS.filter(({ group }) => group === "tasks");
    const titles = (list: Element | undefined) =>
      Array.from(must(list).querySelectorAll("a")).map(
        (link) => link.textContent,
      );
    expect(titles(own)).toEqual(
      inTasks
        .filter((topic) => isHelpForRole(topic, "FINANCE"))
        .map(({ title }) => title),
    );
    expect(titles(own)).toContain("Confirm a customer's payment");
    expect(heading.nextElementSibling).toBe(others);
    expect(titles(others)).toContain("Raise an SPR");
    expect(titles(own).length + titles(others).length).toBe(inTasks.length);
    // Nobody else does what is everybody's own.
    expect(
      within(groupOf(card, "Your account")).queryByText("For other roles"),
    ).toBeNull();
  });

  it("finds pages while somebody types, the best one first, and no more than eight", async () => {
    const user = userEvent.setup();
    const { card, field, titles } = await guide();
    await user.type(field, "uplo");
    expect(titles()[0]).toBe("Upload a customer's PO or another document");
    expect(card.querySelector("details")).toBeNull();
    await user.clear(field);
    expect(card.querySelectorAll("details")).toHaveLength(8);
    await user.type(field, "order");
    expect(titles()).toHaveLength(8);
    expect(await axeViolations(card)).toEqual([]);
  });

  it("lists what comes near the best page, and not what only shares a word with it", async () => {
    const user = userEvent.setup();
    const { card, field, titles } = await guide();
    await user.type(field, "send a pi");
    expect(titles()[0]).toBe("Mark a proforma invoice as sent");
    expect(titles()).toContain("Reverse a proforma invoice and issue it again");
    // Close enough to be named when nothing fits better, as for "my upload".
    expect(titles()).not.toContain("Find a document you uploaded");
    await user.clear(field);
    await user.type(field, "my upload");
    expect(titles()).toContain("Find a document you uploaded");
    // Nothing is listed when even the best one is far off: the subjects stay.
    await user.clear(field);
    await user.type(field, "a good place for lunch near the office");
    expect(card.querySelectorAll("details")).toHaveLength(8);
  });

  it("says whose work it is beside a page of another role, and nothing beside one's own", async () => {
    const user = userEvent.setup();
    const { card, field } = await guide("WAREHOUSE");
    const rowOf = (title: string) =>
      must(within(card).getByRole("link", { name: title }).closest("li"));
    await user.type(field, "raise an spr");
    expect(rowOf("Raise an SPR")).toHaveTextContent(
      /^Raise an SPRProduct manager$/,
    );
    await user.clear(field);
    await user.type(field, "mark an order as packed");
    expect(rowOf("Mark an order as packed")).toHaveTextContent(
      /^Mark an order as packed$/,
    );
    await user.clear(field);
    await user.type(field, "enter an order by hand");
    expect(rowOf("Enter an order by hand")).toHaveTextContent(
      /^Enter an order by handProduct manager and Support$/,
    );
    // More than two would be longer than the title.
    await user.clear(field);
    await user.type(field, "see the kpis");
    expect(rowOf("See the KPIs")).toHaveTextContent(
      /^See the KPIsOther roles$/,
    );
  });

  it("says how many pages it found, and that it has none, once the typing has stopped", async () => {
    const user = userEvent.setup();
    const { card, field, said } = await guide();
    expect(said()).toBe("");
    await user.type(field, "xylophone");
    // Not at every key: the word may still become one that the guide has.
    expect(said()).toBe("");
    const nothing = await within(card).findByText(NOTHING);
    expect(nothing).not.toHaveClass("sr-only");
    // What there is stays to look through.
    expect(card.querySelectorAll("details")).toHaveLength(8);
    await user.clear(field);
    await user.type(field, "raise an spr");
    // It goes at once when there is something, and the count is only said.
    expect(within(card).getByRole("status")).toHaveClass("sr-only");
    expect(await within(card).findByText(/^\d+ pages? of the guide$/)).toBe(
      within(card).getByRole("status"),
    );
  });

  it("goes on to the first page it found at Enter", async () => {
    const user = userEvent.setup();
    const { card, field } = await guide();
    // Nothing found: the field keeps the keyboard.
    await user.type(field, "xylophone{Enter}");
    expect(field).toHaveFocus();
    await user.clear(field);
    await user.type(field, "raise an spr{Enter}");
    expect(
      within(card).getByRole("link", { name: "Raise an SPR" }),
    ).toHaveFocus();
  });
});
