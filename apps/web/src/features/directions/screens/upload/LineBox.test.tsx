import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import i18n from "@/i18n";
import type { DocumentsPages200DataPagesItem } from "@/lib/api/generated/model";
import { LineBox } from "./LineBox";
import { useShownLine } from "./useShownLine";

beforeAll(async () => {
  await i18n.loadNamespaces(["directions-intake"]);
});

const scrolled = vi.fn();
beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(
    function (this: HTMLElement, options) {
      scrolled(this.dataset.slot, options);
    },
  );
});
afterEach(() => {
  scrolled.mockReset();
  vi.restoreAllMocks();
});

const page = (pageNo: number, ...ids: string[]) =>
  ({
    pageNo,
    segments: ids.map((id) => ({ id, box: [0.1, 0.2, 0.3, 0.04], flags: [] })),
  }) as unknown as DocumentsPages200DataPagesItem;

/** A button for each line that can be asked for, and the box on the page that is drawn: undefined while none is. */
function Stand({ drawn }: { drawn?: DocumentsPages200DataPagesItem }) {
  const line = useShownLine();
  return (
    <>
      {["s1", "s2", "none"].map((id) => (
        <button
          key={id}
          type="button"
          onClick={() => {
            line.show(id === "none" ? null : id);
          }}
        >
          {id}
        </button>
      ))}
      <LineBox page={drawn} line={line.line} onRevealed={line.revealed} />
    </>
  );
}

function stand() {
  const user = userEvent.setup();
  const view = render(<Stand />);
  return {
    ask: (id: string) => user.click(screen.getByRole("button", { name: id })),
    on: (drawn: DocumentsPages200DataPagesItem) => {
      view.rerender(<Stand drawn={drawn} />);
    },
  };
}

const theBox = () => screen.queryByRole("img");

describe("the line that somebody asked to see on the page", () => {
  it("has a box where it is printed, which comes into view once its page is drawn", async () => {
    const { ask, on } = stand();
    await ask("s2");
    expect(theBox()).toBeNull();
    expect(scrolled).not.toHaveBeenCalled();
    // The page before is still the one drawn: the line is not on it.
    on(page(1, "s1"));
    expect(theBox()).toBeNull();
    expect(scrolled).not.toHaveBeenCalled();
    on(page(2, "s2"));
    expect(theBox()).toHaveAttribute("data-selected", "true");
    expect(scrolled.mock.calls).toEqual([["line-box", { block: "nearest" }]]);
  });

  it("is just as large as the line, and a little larger where a model placed it by eye", async () => {
    const { ask, on } = stand();
    await ask("s1");
    const size = () => {
      const { left, top, width, height } = theBox()?.style ?? {};
      return [left, top, width, height].map((share) =>
        Number.parseFloat(share ?? ""),
      );
    };
    on(page(1, "s1"));
    expect(size()).toEqual([10, 20, 30, 4]);
    on({ ...page(1, "s1"), readBy: "MODEL" });
    const [left = 0, top = 0, width = 0, height = 0] = size();
    expect([left < 10, top < 20, width > 30, height > 4]).toEqual([
      true,
      true,
      true,
      true,
    ]);
  });

  it("stays when the person turns away and back, without pulling them to it again", async () => {
    const { ask, on } = stand();
    await ask("s1");
    on(page(1, "s1"));
    on(page(2, "s2"));
    expect(theBox()).toBeNull();
    on(page(1, "s1"));
    expect(theBox()).not.toBeNull();
    expect(scrolled).toHaveBeenCalledTimes(1);
  });

  it("comes into view again when it is asked for again, and goes when there is no line to show", async () => {
    const { ask, on } = stand();
    await ask("s1");
    on(page(1, "s1"));
    await ask("s1");
    expect(scrolled).toHaveBeenCalledTimes(2);
    await ask("none");
    expect(theBox()).toBeNull();
  });
});
