import type { Role } from "@orderpilot/shared";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link } from "react-router";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { axeViolations } from "@/test/axe";
import { must } from "@/test/must";
import { SettingsPage } from "../../SettingsPage";
import { loadSettingsWords, renderSettings } from "../settingsTestKit";

beforeAll(loadSettingsWords);

/** One page of the guide, by its address. */
async function open(topic: string, title: string, role: Role = "SUPPORT") {
  renderSettings(<SettingsPage />, {
    role,
    route: `/settings?section=help&topic=${topic}`,
  });
  return screen.findByRole("region", { name: title });
}

const PLACE = /^Open /;

describe("a page of the help guide", () => {
  it("says what to do in steps, with the names on the screen standing out, and opens the place", async () => {
    const page = await open(
      "upload-document",
      "Upload a customer's PO or another document",
    );
    expect(within(page).getByRole("heading", { level: 2 })).toHaveTextContent(
      "Upload a customer's PO or another document",
    );
    const steps = within(page).getByRole("list");
    expect(steps.tagName).toBe("OL");
    expect(within(steps).getAllByRole("listitem").length).toBeGreaterThan(1);
    expect(page.querySelectorAll("strong").length).toBeGreaterThan(0);
    // The marks round a name are for this page to read, and not for a person.
    expect(page).not.toHaveTextContent("**");
    expect(
      within(page).getByRole("link", { name: "Open the Upload page" }),
    ).toHaveAttribute("href", "/upload");
    // It is Support's own work, so nobody else is named.
    expect(within(page).queryByText(/^Who does this/)).toBeNull();
    // The list and the glossary make room for it.
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(screen.queryByText("What the words mean")).toBeNull();
    expect(await axeViolations(page)).toEqual([]);
  });

  it("names whose work it is to anybody else, and has no button for them", async () => {
    const page = await open("raise-spr", "Raise an SPR", "WAREHOUSE");
    expect(
      within(page).getByText("Who does this: Product manager."),
    ).toBeVisible();
    // How it is done is no secret.
    expect(within(page).getAllByRole("listitem").length).toBeGreaterThan(1);
    expect(within(page).queryByRole("link", { name: PLACE })).toBeNull();
  });

  it("does not list all the roles but one's own", async () => {
    const page = await open(
      "order-progress",
      "See where an order is",
      "SYSTEM_ADMIN",
    );
    expect(
      within(page).getByText("Who does this: every role but yours."),
    ).toBeVisible();
  });

  it("opens a section of Settings, and nothing for what is done from any page", async () => {
    const theme = await open("theme", "Change between light and dark");
    expect(
      within(theme).getByRole("link", { name: "Open Appearance in Settings" }),
    ).toHaveAttribute("href", "/settings?section=appearance");
  });

  it("has no steps and no button for what the app cannot do", async () => {
    const page = await open(
      "change-records",
      "Change a customer, a vendor, an item or a price",
    );
    expect(page).toHaveTextContent("OrderPilot cannot change them.");
    expect(within(page).queryByRole("list")).toBeNull();
    expect(within(page).queryByRole("link", { name: PLACE })).toBeNull();
  });

  it("is the list of all pages for an address the guide does not know", async () => {
    renderSettings(<SettingsPage />, {
      route: "/settings?section=help&topic=nowhere",
    });
    expect(
      await screen.findByRole("region", { name: "What do you want to do?" }),
    ).toBeVisible();
  });
});

describe("between the list and a page of the guide", () => {
  const search = () =>
    screen.findByRole("searchbox", { name: "Search the help guide" });

  it("leads the keyboard to the new title, and back to the page that was read", async () => {
    const user = userEvent.setup();
    renderSettings(<SettingsPage />, { route: "/settings?section=help" });
    await user.type(await search(), "raise an spr");
    await user.click(screen.getByRole("link", { name: "Raise an SPR" }));
    expect(
      await screen.findByRole("heading", { name: "Raise an SPR" }),
    ).toHaveFocus();
    await user.click(screen.getByRole("link", { name: "All pages" }));
    // What was typed is still there, and so is the page in what it found.
    expect(await search()).toHaveValue("raise an spr");
    expect(screen.getByRole("link", { name: "Raise an SPR" })).toHaveFocus();
  });

  it("opens the subject of the page that was read, for the way back", async () => {
    const user = userEvent.setup();
    renderSettings(<SettingsPage />, {
      route: "/settings?section=help&topic=raise-spr",
    });
    const title = await screen.findByRole("heading", { name: "Raise an SPR" });
    // The first page of a visit takes the focus from nobody.
    expect(title).not.toHaveFocus();
    await user.click(screen.getByRole("link", { name: "All pages" }));
    await search();
    const link = screen.getByRole("link", { name: "Raise an SPR" });
    expect(link).toHaveFocus();
    const open = Array.from(document.querySelectorAll("details")).filter(
      (one) => one.open,
    );
    expect(open).toEqual([must(link.closest("details"))]);
  });

  it("leaves the keyboard where it is when a link outside the page was pressed, and brings the title into sight", async () => {
    const seen = vi.spyOn(HTMLElement.prototype, "scrollIntoView");
    const user = userEvent.setup();
    renderSettings(
      <>
        <SettingsPage />
        <Link to="/settings?section=help&topic=theme">From Spark</Link>
      </>,
      { route: "/settings?section=help" },
    );
    await search();
    await user.click(screen.getByRole("link", { name: "From Spark" }));
    const title = await screen.findByRole("heading", {
      name: "Change between light and dark",
    });
    expect(screen.getByRole("link", { name: "From Spark" })).toHaveFocus();
    await waitFor(() => {
      expect(seen.mock.contexts).toContain(title);
    });
    seen.mockRestore();
  });
});
