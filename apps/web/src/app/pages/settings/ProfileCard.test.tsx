import { QueryClient } from "@tanstack/react-query";
import { act, screen, waitFor, within } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { myPictureKey } from "@/lib/useMyPicture";
import { useSessionStore } from "@/stores/session";
import { stubImage } from "@/test/fakeImage";
import { sessionFor } from "@/test/fixtures";
import { ProfileCard } from "./ProfileCard";
import {
  answerMine,
  APPROVED_ID,
  approvedPicture,
  emptyPicture,
  pendingPicture,
} from "./pictureTestKit";
import { loadSettingsWords, renderSettings } from "./settingsTestKit";

beforeAll(loadSettingsWords);

beforeEach(() => {
  stubImage("load");
});

describe("who is signed in", () => {
  it("has the person's name as its heading, then the role and the email", () => {
    answerMine(emptyPicture());
    renderSettings(<ProfileCard />, { role: "FINANCE" });
    const { user } = sessionFor("FINANCE");
    const card = screen.getByRole("region", { name: "Profile" });
    const name = within(card).getByRole("heading", {
      level: 2,
      name: user.displayName,
    });
    expect(name.nextElementSibling).toHaveTextContent("Finance");
    expect(name.nextElementSibling?.nextElementSibling).toHaveTextContent(
      user.email,
    );
  });

  it("says once that a demo account is shared, and nothing of it outside a demo session", () => {
    const shared =
      "This demo account is shared: everyone who signs in as this role sees its picture and its availability, and can change them.";
    answerMine(emptyPicture());
    renderSettings(<ProfileCard />);
    expect(screen.getAllByText(/demo/i)).toHaveLength(1);
    expect(screen.getByText(shared)).toBeInTheDocument();
    act(() => {
      useSessionStore
        .getState()
        .setSession({ ...sessionFor("SUPPORT"), demo: false });
    });
    expect(screen.queryByText(/demo/i)).toBeNull();
  });
});

/** Renders the card and waits until the picture route has been answered and drawn. */
async function renderAnswered() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  renderSettings(<ProfileCard />, { client });
  const userId = useSessionStore.getState().session?.user.id ?? "";
  await waitFor(() => {
    expect(client.getQueryState(myPictureKey(userId))?.status).toBe("success");
  });
  // The stubbed image answers in a microtask: one macrotask later it has been drawn or never will be.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe("the picture on the profile card", () => {
  it("draws the approved picture", async () => {
    answerMine(approvedPicture());
    await renderAnswered();
    const images = document.querySelectorAll("img");
    expect(images).toHaveLength(1);
    expect(images[0]?.getAttribute("src")).toBe(
      `/api/v1/profile-pictures/${APPROVED_ID}/image`,
    );
  });

  it("never draws a waiting picture on the avatar, which shows what others see", async () => {
    answerMine({ ...approvedPicture(), pending: pendingPicture().pending });
    await renderAnswered();
    const avatar = document.querySelector('[data-slot="avatar"]');
    expect(avatar).toHaveClass("size-20");
    expect(avatar?.querySelector("img")?.getAttribute("src")).toBe(
      `/api/v1/profile-pictures/${APPROVED_ID}/image`,
    );
  });

  it("keeps the initials on the avatar while the first picture waits", async () => {
    answerMine(pendingPicture());
    await renderAnswered();
    const avatar = document.querySelector('[data-slot="avatar"]');
    expect(avatar?.querySelector("img")).toBeNull();
    expect(avatar).toHaveTextContent("MT");
  });
});
