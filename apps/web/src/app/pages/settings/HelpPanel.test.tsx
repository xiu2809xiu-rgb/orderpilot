import { ROLES } from "@orderpilot/shared";
import { screen, within } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";
import { GLOSSARY_KEYS } from "@/components/common/glossary";
import i18n from "@/i18n";
import { SettingsPage } from "../SettingsPage";
import { loadSettingsWords, renderSettings } from "./settingsTestKit";

beforeAll(async () => {
  await loadSettingsWords();
  await i18n.loadNamespaces("components");
});

describe("the Help and words section", () => {
  it("is reached by ?section=help and says what the words mean, one entry for each glossary word", async () => {
    renderSettings(<SettingsPage />, { route: "/settings?section=help" });
    const section = (
      await screen.findByRole("heading", {
        level: 2,
        name: "What the words mean",
      })
    ).closest("section");
    if (!section) throw new Error("The words have no section");
    expect(within(section).getAllByRole("term")).toHaveLength(
      GLOSSARY_KEYS.length,
    );
    expect(
      within(
        screen.getByRole("navigation", { name: "Settings sections" }),
      ).getByRole("link", { name: "Help and words" }),
    ).toHaveAttribute("aria-current", "page");
  });

  it.each(ROLES)(
    "is listed for %s, because Settings has no gate",
    async (role) => {
      renderSettings(<SettingsPage />, { role });
      const link = await screen.findByRole("link", { name: "Help and words" });
      expect(link).toHaveAttribute("href", "/settings?section=help");
    },
  );
});
