import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { beforeAll, describe, expect, it } from "vitest";
import type { MyPicture } from "@orderpilot/shared";
import { axeViolations } from "@/test/axe";
import { stubImage } from "@/test/fakeImage";
import { must } from "@/test/must";
import { server } from "@/test/server";
import { PictureEditor } from "./PictureEditor";
import {
  answerMine,
  APPROVED_ID,
  approvedPicture,
  emptyPicture,
  failMine,
  NOON,
  PENDING_ID,
  pendingPicture,
} from "./pictureTestKit";
import { ProfileCard } from "./ProfileCard";
import { loadSettingsWords, renderSettings } from "./settingsTestKit";

beforeAll(loadSettingsWords);

const choose = () => screen.queryByRole("button", { name: "Choose a picture" });
const another = () => screen.queryByRole("button", { name: "Choose another" });
const remove = () => screen.queryByRole("button", { name: "Remove picture" });

const editor = (role?: Parameters<typeof renderSettings>[1]) =>
  renderSettings(<PictureEditor imageFailed={false} />, role);

const TURNED_DOWN: MyPicture = {
  ...emptyPicture(1),
  notice: {
    kind: "REJECTED",
    reasonCode: "not_clear",
    note: "Please face the camera",
    decidedAt: NOON,
  },
};
const TAKEN_DOWN: MyPicture = {
  ...emptyPicture(1),
  notice: {
    kind: "TAKEN_DOWN",
    reasonCode: "reported",
    note: null,
    decidedAt: NOON,
  },
};

describe("a person's own profile picture", () => {
  it("shows a loading state first, announced once", () => {
    answerMine(emptyPicture());
    editor();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Loading your profile picture",
    );
  });

  it("says what failed, with the trace id and a way to try again", async () => {
    failMine("trace-picture-card");
    editor();
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByText("trace-picture-card")).toBeInTheDocument();
    answerMine(emptyPicture());
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByRole("button", { name: "Choose a picture" }),
    ).toBeEnabled();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("is one button when there is no picture, and not a word more", async () => {
    answerMine(emptyPicture());
    const { container } = editor();
    await waitFor(() => {
      expect(choose()).toBeEnabled();
    });
    expect(another()).toBeNull();
    expect(remove()).toBeNull();
    expect(container.textContent).toBe("Choose a picture");
  });

  it("is two buttons when a picture is approved: the picture itself says so", async () => {
    stubImage("load");
    answerMine(approvedPicture());
    const { container } = editor();
    await waitFor(() => {
      expect(another()).toBeEnabled();
    });
    expect(remove()).toBeEnabled();
    expect(container.textContent).toBe("Choose anotherRemove picture");
  });

  it("says that a picture waits, who can see it, and offers to change or take it back", async () => {
    stubImage("load");
    answerMine(pendingPicture());
    editor();
    expect(await screen.findByText("Waiting for review")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Only you and the reviewers see it until it is approved.",
      ),
    ).toBeInTheDocument();
    expect(another()).toBeEnabled();
    expect(remove()).toBeEnabled();
  });

  it("tells the owner that an AI tool looked, and never what it found", async () => {
    answerMine(pendingPicture("CHECKED"));
    editor();
    expect(
      await screen.findByText(
        "An AI tool looked at it and told the reviewer what it saw. It decided nothing.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/looks fine|closer look|concern/i)).toBeNull();
  });

  it.each(["NOT_ALLOWED", "NOT_RUN"] as const)(
    "does not mention an AI tool that never looked (%s)",
    async (status) => {
      answerMine(pendingPicture(status));
      const { container } = editor();
      await screen.findByText("Waiting for review");
      expect(container.textContent).not.toMatch(/\bAI\b/);
    },
  );

  it("never says colleagues can see the picture", async () => {
    answerMine(approvedPicture());
    const { container } = editor();
    await waitFor(() => {
      expect(another()).toBeEnabled();
    });
    expect(container.textContent).not.toMatch(/colleagues|everyone can see/i);
  });

  it("tells a reviewer that someone else has to review their own picture", async () => {
    answerMine(pendingPicture());
    editor({ role: "SYSTEM_ADMIN" });
    expect(
      await screen.findByText(
        "You may review pictures, but not your own. Another administrator has to review this one.",
      ),
    ).toBeInTheDocument();
  });

  it("does not say that to a person who cannot review", async () => {
    answerMine(pendingPicture());
    editor({ role: "PRODUCT_MANAGER" });
    await screen.findByText("Waiting for review");
    expect(screen.queryByText(/Another administrator/)).toBeNull();
  });

  it("reads the reason and the reviewer's note after a picture was not approved", async () => {
    answerMine(TURNED_DOWN);
    editor();
    expect(
      await screen.findByText("Your last picture was not approved"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("It is too dark, blurred or small to see who is in it."),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Note from the reviewer: Please face the camera"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "The picture was deleted. Choose another one when you are ready.",
      ),
    ).toBeInTheDocument();
  });

  it("reads the reason after a picture was taken down, and no note when there is none", async () => {
    answerMine(TAKEN_DOWN);
    editor();
    expect(
      await screen.findByText("A reviewer took your picture down"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("It was reported to a reviewer."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Note from the reviewer/)).toBeNull();
  });

  it("turns choosing off and says why once every upload of the day is used", async () => {
    answerMine(emptyPicture(10));
    editor();
    expect(
      await screen.findByText(
        "You have used all 10 uploads for now. Try again later.",
      ),
    ).toBeInTheDocument();
    expect(choose()).toBeDisabled();
    // The note says it once: "0 more pictures" is not said as well.
    expect(screen.queryByText(/You can send/)).toBeNull();
  });

  it.each([
    [9, "You can send 1 more picture in the next 24 hours."],
    [8, "You can send 2 more pictures in the next 24 hours."],
  ])("counts the uploads left when few are: %i used", async (used, words) => {
    answerMine(emptyPicture(used));
    editor();
    expect(await screen.findByText(words)).toBeInTheDocument();
  });

  it("does not count them while there are plenty", async () => {
    answerMine(emptyPicture(7));
    editor();
    await waitFor(() => {
      expect(choose()).toBeEnabled();
    });
    expect(screen.queryByText(/You can send/)).toBeNull();
  });

  // Each answer the route can give is a state. The preview and the refusal
  // need a chosen file, and PictureEditor.choose.test.tsx checks those two.
  it.each([
    ["empty", emptyPicture(), "Choose a picture"],
    ["waiting", pendingPicture("CHECKED"), "Waiting for review"],
    ["approved", approvedPicture(), "Choose another"],
    ["rejected", TURNED_DOWN, "Your last picture was not approved"],
    ["taken down", TAKEN_DOWN, "A reviewer took your picture down"],
    [
      "at the limit",
      emptyPicture(10),
      "You have used all 10 uploads for now. Try again later.",
    ],
  ] as const)(
    "has no accessibility violations when it is %s",
    async (_state, data, expected) => {
      stubImage("load");
      answerMine(data);
      const { container } = editor();
      await screen.findByText(expected);
      expect(await axeViolations(container)).toEqual([]);
    },
  );

  it("has no accessibility violations when it could not be read", async () => {
    failMine();
    const { container } = editor();
    await screen.findByText("trace-picture-card");
    expect(await axeViolations(container)).toEqual([]);
  });
});

// The avatar of the card shows what everybody else sees; the picture that
// waits is drawn beside its own words.
describe("the pictures on the profile card", () => {
  const sources = () =>
    [...document.querySelectorAll("img")].map((image) =>
      image.getAttribute("src"),
    );

  it("draws a waiting picture to its owner beside its words, with the one button that takes it back", async () => {
    stubImage("load");
    answerMine(pendingPicture());
    renderSettings(<ProfileCard />);
    await screen.findByText("Waiting for review");
    await waitFor(() => {
      expect(sources()).toEqual([
        `/api/v1/profile-pictures/${PENDING_ID}/image`,
      ]);
    });
    const image = document.querySelector("img");
    // The picture has a box of its own at the start of the row.
    const row = must(image?.closest("div")?.parentElement);
    expect(row).toHaveTextContent("Waiting for review");
    expect(
      within(row).getByRole("button", { name: "Remove picture" }),
    ).toBeEnabled();
    expect(
      screen.getAllByRole("button", { name: "Remove picture" }),
    ).toHaveLength(1);
  });

  it("draws the waiting picture smaller than the 80 px avatar that keeps the initials", async () => {
    answerMine(pendingPicture());
    const { container } = renderSettings(<ProfileCard />);
    await screen.findByText("Waiting for review");
    const [own, waiting] = container.querySelectorAll('[data-slot="avatar"]');
    expect(own).toHaveClass("size-20");
    expect(own).toHaveTextContent("MT");
    expect(waiting).toHaveClass("size-16");
    // In a box as wide as the avatar above, so the words share a left edge.
    expect(waiting?.parentElement).toHaveClass("w-20", "justify-center");
  });

  it("draws both while a new picture waits and the approved one still shows", async () => {
    stubImage("load");
    answerMine({ ...approvedPicture(), pending: pendingPicture().pending });
    renderSettings(<ProfileCard />);
    await screen.findByText("Waiting for review");
    await waitFor(() => {
      expect(sources()).toEqual([
        `/api/v1/profile-pictures/${APPROVED_ID}/image`,
        `/api/v1/profile-pictures/${PENDING_ID}/image`,
      ]);
    });
    // Both could be drawn, so nothing says otherwise.
    expect(screen.queryByText("The picture could not be shown.")).toBeNull();
  });

  it("keeps the initials and says so when the approved picture cannot be shown", async () => {
    stubImage("fail");
    answerMine(approvedPicture());
    renderSettings(<ProfileCard />);
    expect(
      await screen.findByText("The picture could not be shown."),
    ).toBeInTheDocument();
    expect(screen.getByText("MT")).toBeInTheDocument();
  });

  it("says so once when the waiting picture cannot be shown, and draws the initials in its place", async () => {
    stubImage("fail");
    answerMine(pendingPicture());
    const { container } = renderSettings(<ProfileCard />);
    expect(
      await screen.findByText("The picture could not be shown."),
    ).toBeInTheDocument();
    const [, waiting] = container.querySelectorAll('[data-slot="avatar"]');
    expect(waiting).toHaveTextContent("MT");
  });

  it("drops 'could not be shown' once the picture that failed is taken back", async () => {
    stubImage("fail");
    answerMine(approvedPicture());
    server.use(
      http.post(`*/api/v1/profile-pictures/${APPROVED_ID}/withdraw`, () =>
        HttpResponse.json({ data: emptyPicture(1) }),
      ),
    );
    renderSettings(<ProfileCard />);
    const user = userEvent.setup();
    await screen.findByText("The picture could not be shown.");
    await user.click(screen.getByRole("button", { name: "Remove picture" }));
    await user.click(await screen.findByRole("button", { name: "Remove" }));
    expect(
      await screen.findByRole("button", { name: "Choose a picture" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("The picture could not be shown.")).toBeNull();
  });
});
