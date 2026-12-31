import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { fakeMotion } from "@/test/fakeMotion";
import { SettingsPage } from "../SettingsPage";
import { pictureItem, serveReview } from "./reviewTestKit";
import { loadSettingsWords, renderSettings } from "./settingsTestKit";

beforeAll(loadSettingsWords);

const nav = () => screen.getByRole("navigation", { name: "Settings sections" });
const links = () => within(nav()).getAllByRole("link");
const current = () =>
  links()
    .filter((link) => link.getAttribute("aria-current") === "page")
    .map((link) => link.textContent);

describe("the section list", () => {
  it("marks the section the address names as the current page, and no other", async () => {
    renderSettings(<SettingsPage />, { route: "/settings?section=appearance" });
    expect(
      await screen.findByRole("heading", { level: 2, name: "Theme" }),
    ).toBeInTheDocument();
    expect(current()).toEqual(["Appearance"]);
    // The list is not read again to a person who cannot see the page change.
    expect(screen.getByText("Showing Appearance")).toHaveAttribute(
      "role",
      "status",
    );
  });

  it("lets the mark of the section glide to the section a person picks", async () => {
    const runs = fakeMotion();
    renderSettings(<SettingsPage />);
    const link = within(nav()).getByRole("link", { name: "Appearance" });
    await waitFor(() => {
      expect(nav()).toHaveAttribute("data-glides");
    });
    await userEvent.click(link);
    await waitFor(() => {
      expect(link).toHaveAttribute("data-glide", "on");
    });
    expect(runs.map((run) => run.entry)).toEqual([link, link]);
  });

  it("falls back to Account when the section is missing or unknown", async () => {
    const first = renderSettings(<SettingsPage />, {
      route: "/settings?section=nowhere",
    });
    expect(
      await screen.findByRole("region", { name: "Profile" }),
    ).toBeInTheDocument();
    expect(current()).toEqual(["Account"]);
    first.unmount();
    renderSettings(<SettingsPage />);
    expect(
      await screen.findByRole("region", { name: "Profile" }),
    ).toBeInTheDocument();
    expect(current()).toEqual(["Account"]);
  });

  /** Each group of the list by its label, with the sections under it. */
  const groups = () =>
    Object.fromEntries(
      within(nav())
        .getAllByRole("group")
        .map((group) => [
          group.getAttribute("aria-label") ?? "",
          within(group)
            .getAllByRole("link")
            .map((link) => link.textContent),
        ]),
    );

  it("has three groups for everybody: You, App and Help", async () => {
    renderSettings(<SettingsPage />, { role: "FINANCE" });
    await screen.findByRole("navigation", { name: "Settings sections" });
    expect(groups()).toEqual({
      You: ["Account", "Privacy"],
      App: ["Appearance", "AI assistant"],
      Help: ["Keyboard shortcuts", "Help and words"],
    });
  });

  it("keeps the pages of whoever runs or checks OrderPilot in a group of their own", async () => {
    const admin = renderSettings(<SettingsPage />, { role: "SYSTEM_ADMIN" });
    await screen.findByRole("navigation", { name: "Settings sections" });
    expect(groups().Admin).toEqual([
      "Controls",
      "System health",
      "Profile pictures",
    ]);
    admin.unmount();
    renderSettings(<SettingsPage />, { role: "APPROVER" });
    await screen.findByRole("navigation", { name: "Settings sections" });
    expect(groups().Admin).toEqual(["Controls"]);
  });

  it("lists Controls only for a role that can open one of its pages, and System health only for the system admin", async () => {
    const names = async (role: "FINANCE" | "APPROVER" | "SYSTEM_ADMIN") => {
      const view = renderSettings(<SettingsPage />, { role });
      await screen.findByRole("navigation", { name: "Settings sections" });
      const found = links().map((link) => link.textContent);
      view.unmount();
      return found;
    };
    expect(await names("FINANCE")).not.toContain("Controls");
    expect(await names("FINANCE")).not.toContain("Profile pictures");
    const approver = await names("APPROVER");
    expect(approver).toContain("Controls");
    expect(approver).not.toContain("System health");
    // Reviewing pictures is user administration: only a holder of users.manage sees it.
    expect(approver).not.toContain("Profile pictures");
    const admin = await names("SYSTEM_ADMIN");
    expect(admin).toContain("Controls");
    expect(admin).toContain("System health");
    expect(admin).toContain("Profile pictures");
  });

  it("says a role may not open a section it follows a stale link to, and keeps the list", async () => {
    renderSettings(<SettingsPage />, {
      role: "FINANCE",
      route: "/settings?section=health",
    });
    expect(
      await screen.findByRole("heading", {
        name: "You do not have access to this",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Your role does not include this section. A system admin can change what a role may open.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { level: 2, name: "System health" }),
    ).not.toBeInTheDocument();
    // The list stays, and none of it is marked as the page being shown.
    expect(links().length).toBe(6);
    expect(current()).toEqual([]);
  });

  it("says how many pictures wait beside their own entry, and beside no other", async () => {
    serveReview([pictureItem(1), pictureItem(2)]);
    renderSettings(<SettingsPage />, { role: "SYSTEM_ADMIN" });
    await waitFor(() => {
      expect(
        links()
          .map((link) => link.textContent)
          .filter((words) => /\d/.test(words)),
      ).toEqual(["Profile pictures2 waiting"]);
    });
  });

  it("links each section by its address, so Back and a shared link work", async () => {
    renderSettings(<SettingsPage />, { role: "SYSTEM_ADMIN" });
    await screen.findByRole("navigation", { name: "Settings sections" });
    expect(
      within(nav()).getByRole("link", { name: "Keyboard shortcuts" }),
    ).toHaveAttribute("href", "/settings?section=shortcuts");
  });
});

describe("the section list on a phone, where it is one row that scrolls", () => {
  const scrolled = vi.fn<(this: Element, options: unknown) => void>();

  // jsdom has no scrollIntoView of its own, so nothing has to be put back but
  // its absence.
  afterEach(() => {
    Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
    scrolled.mockReset();
  });

  it("brings the current entry into view, on the way in and after each change", async () => {
    HTMLElement.prototype.scrollIntoView = scrolled;
    renderSettings(<SettingsPage />, { route: "/settings?section=help" });
    await screen.findByRole("navigation", { name: "Settings sections" });
    const seen = () =>
      scrolled.mock.contexts.map((element) => element.textContent);
    expect(seen()).toEqual(["Help and words"]);
    // As little as it takes: the page itself must not jump.
    expect(scrolled).toHaveBeenCalledWith({
      block: "nearest",
      inline: "nearest",
    });
    await userEvent.click(within(nav()).getByRole("link", { name: "Privacy" }));
    expect(seen()).toEqual(["Help and words", "Privacy"]);
  });
});
