import { QueryClient } from "@tanstack/react-query";
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import type { ReactNode } from "react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { useLiveUpdates } from "@/lib/live/useLiveUpdates";
import type * as PrepareModule from "@/lib/pictures/prepare-picture";
import { stubImage } from "@/test/fakeImage";
import { lineAnswer, openLine } from "@/test/liveLine";
import { server } from "@/test/server";
import { watchProgress } from "@/test/watchProgress";
import { PictureEditor } from "./PictureEditor";
import {
  answerMine,
  APPROVED_ID,
  approvedPicture,
  emptyPicture,
  MINE,
  pendingPicture,
} from "./pictureTestKit";
import { loadSettingsWords, renderSettings } from "./settingsTestKit";

// What a person can and cannot press while a picture is on its way, and the
// file window itself. The browser's own canvas is not in jsdom, so the
// preparation is stood in for (prepare-picture.test.ts covers it).
const prepare = vi.hoisted(() => vi.fn());
vi.mock("@/lib/pictures/prepare-picture", async (original) => {
  const actual = await original<typeof PrepareModule>();
  return { ...actual, preparePicture: prepare };
});

beforeAll(loadSettingsWords);

const BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
const PREPARED = {
  blob: new Blob([BYTES], { type: "image/jpeg" }),
  dataUrl: "data:image/jpeg;base64,/9j/2Q==",
};

beforeEach(() => {
  prepare.mockReset();
  prepare.mockResolvedValue(PREPARED);
  document.cookie = "op_csrf=csrf-picture";
});

afterEach(() => {
  vi.useRealTimers();
});

const field = () => screen.getByTestId<HTMLInputElement>("picture-file");
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const file = () => new File([BYTES], "me.png", { type: "image/png" });
/** The grey square that stands where the preview will come. */
const placeholder = (container: HTMLElement) =>
  container.querySelector('[data-slot="skeleton"].size-32');

/** A promise the test ends itself. */
function held<T>() {
  let release: (value: T) => void = () => undefined;
  const wait = new Promise<T>((resolve) => {
    release = resolve;
  });
  return { wait, release };
}

describe("the file window", () => {
  it("opens from the button, and offers only the kinds a picture can have", async () => {
    answerMine(emptyPicture());
    renderSettings(<PictureEditor imageFailed={false} />);
    await screen.findByRole("button", { name: "Choose a picture" });
    const opened = vi.fn();
    field().addEventListener("click", opened);
    await userEvent.click(button("Choose a picture"));
    expect(opened).toHaveBeenCalledTimes(1);
    expect(field().accept).toBe("image/png,image/jpeg,image/webp");
  });

  it("can be given the same file again after a Cancel", async () => {
    answerMine(emptyPicture());
    renderSettings(<PictureEditor imageFailed={false} />);
    const user = userEvent.setup();
    await screen.findByRole("button", { name: "Choose a picture" });
    const same = file();
    await user.upload(field(), same);
    await user.click(await screen.findByRole("button", { name: "Cancel" }));
    // A browser says nothing when the file a field already holds is chosen
    // again, and neither does this upload: the field has to be emptied.
    await user.upload(field(), same);
    expect(
      await screen.findByRole("button", { name: "Send for review" }),
    ).toBeEnabled();
    expect(prepare).toHaveBeenCalledTimes(2);
  });
});

describe("while a picture is on its way", () => {
  it("says that it is being prepared, holds its place, and lets nothing be pressed", async () => {
    const first = held<typeof PREPARED>();
    prepare.mockReturnValueOnce(first.wait);
    answerMine(emptyPicture());
    const { container } = renderSettings(<PictureEditor imageFailed={false} />);
    await screen.findByRole("button", { name: "Choose a picture" });
    expect(placeholder(container)).toBeNull();
    await userEvent.upload(field(), file());
    expect(screen.getByRole("status")).toHaveTextContent(
      "Preparing your picture",
    );
    expect(placeholder(container)).not.toBeNull();
    expect(button("Choose a picture")).toBeDisabled();

    await act(async () => {
      first.release(PREPARED);
      await first.wait;
    });
    expect(button("Send for review")).toBeEnabled();
    expect(button("Cancel")).toBeEnabled();
    expect(button("Choose a picture")).toBeEnabled();
    expect(placeholder(container)).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent("");
  });

  it("does not send the first picture while a second one is being prepared", async () => {
    answerMine(emptyPicture());
    renderSettings(<PictureEditor imageFailed={false} />);
    await screen.findByRole("button", { name: "Choose a picture" });
    await userEvent.upload(field(), file());
    await screen.findByRole("button", { name: "Send for review" });
    const second = held<typeof PREPARED>();
    prepare.mockReturnValueOnce(second.wait);
    await userEvent.upload(field(), file());
    expect(button("Send for review")).toBeDisabled();
    expect(button("Cancel")).toBeDisabled();
    await act(async () => {
      second.release(PREPARED);
      await second.wait;
    });
    expect(button("Send for review")).toBeEnabled();
  });

  it("says that it is being sent, and lets nothing be pressed until it is answered", async () => {
    stubImage("load");
    answerMine(approvedPicture());
    const answer = held<undefined>();
    server.use(
      http.put(MINE, async () => {
        await answer.wait;
        return HttpResponse.json({
          data: { ...approvedPicture(), pending: pendingPicture().pending },
        });
      }),
    );
    renderSettings(<PictureEditor imageFailed={false} />);
    await screen.findByRole("button", { name: "Choose another" });
    await userEvent.upload(field(), file());
    const send = await screen.findByRole("button", { name: "Send for review" });
    await userEvent.click(send);
    expect(send).toHaveAttribute("aria-busy", "true");
    expect(send).toHaveAttribute("aria-disabled", "true");
    for (const name of ["Cancel", "Choose another", "Remove picture"]) {
      expect(button(name), name).toBeDisabled();
    }

    answer.release(undefined);
    expect(await screen.findByText("Waiting for review")).toBeInTheDocument();
    expect(button("Choose another")).toBeEnabled();
    expect(button("Remove picture")).toBeEnabled();
  });

  it("shows the ring on Remove until the picture is gone and the question with it", async () => {
    stubImage("load");
    answerMine(approvedPicture());
    const answer = held<undefined>();
    server.use(
      http.post(
        `*/api/v1/profile-pictures/${APPROVED_ID}/withdraw`,
        async () => {
          await answer.wait;
          return HttpResponse.json({ data: emptyPicture(1) });
        },
      ),
    );
    renderSettings(<PictureEditor imageFailed={false} />);
    await userEvent.click(
      await screen.findByRole("button", { name: "Remove picture" }),
    );
    const remove = await screen.findByRole("button", { name: "Remove" });
    const seen = watchProgress(remove);
    await userEvent.click(remove);
    expect(remove).toHaveAttribute("data-progress", "working");
    answer.release(undefined);
    expect(
      await screen.findByRole("button", { name: "Choose a picture" }),
    ).toBeEnabled();
    expect(seen).toEqual(["at rest", "working", "gone"]);
  });
});

/** The live updates beside the section, as the shell has them. */
function Listening({ children }: { children: ReactNode }) {
  useLiveUpdates();
  return children;
}

describe("a page that stays open", () => {
  it("learns by itself that the picture was approved", async () => {
    stubImage("load");
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const line = openLine();
    server.use(http.get("*/api/v1/live", () => lineAnswer(line)));
    answerMine(pendingPicture());
    renderSettings(
      <Listening>
        <PictureEditor imageFailed={false} />
      </Listening>,
    );
    await screen.findByText("Waiting for review");
    // It asks once more when the line opens, and from then on only when it is told.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });
    answerMine(approvedPicture());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(40_000);
    });
    expect(screen.getByText("Waiting for review")).toBeInTheDocument();

    line.tell("profile-pictures");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });
    await waitFor(() => {
      expect(screen.queryByText("Waiting for review")).toBeNull();
    });
    expect(button("Remove picture")).toBeEnabled();
  });

  it("takes no focus when a person comes back to the section", async () => {
    answerMine(emptyPicture());
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const first = renderSettings(<PictureEditor imageFailed={false} />, {
      client,
    });
    await screen.findByRole("button", { name: "Choose a picture" });
    first.unmount();
    // The answer is still known, so the button is there from the first moment.
    renderSettings(<PictureEditor imageFailed={false} />, { client });
    expect(button("Choose a picture")).toBeEnabled();
    expect(document.body).toHaveFocus();
  });
});
