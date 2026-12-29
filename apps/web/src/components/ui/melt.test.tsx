import { render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { Bone } from "@/app/shell/skeletons/Bone";
import { StandIn } from "@/components/common/StandIn";
import { fakeMotion, type FakeRun } from "@/test/fakeMotion";
import { must } from "@/test/must";
import { melt } from "./placeholderRef";
import { Skeleton } from "./skeleton";

// What is asked of the browser when a placeholder goes. That it can be seen,
// and that nothing on the page moves, is measured in a real browser
// (apps/e2e/tests/page-fills.spec.ts).

const GREY = "rgb(200, 200, 200)";
const clock = performance.now.bind(performance);

let runs: FakeRun[];
/** How much later it is than the clock says. */
let later = 0;
/** Not in the page: a block is measured while it goes, and its colour must stand till then. */
const sheet = document.createElement("style");
sheet.textContent = `.dx-bone, [data-slot="skeleton"] { background-color: ${GREY}; }`;

beforeAll(async () => {
  await melt.load();
});

beforeEach(() => {
  document.head.append(sheet);
  runs = fakeMotion();
  later = 0;
  vi.spyOn(performance, "now").mockImplementation(() => clock() + later);
});

afterEach(() => {
  vi.restoreAllMocks();
  sheet.remove();
});

/** A page as the shell draws it: one child of `main` holds it. */
const page = (children: ReactNode) => (
  <main>
    <div data-testid="page">{children}</div>
  </main>
);

/** Draws a page that waits and then, some time later, what it waited for. */
async function fills(waiting: ReactNode, there: ReactNode, after = 60) {
  const { rerender } = render(page(waiting));
  const stood = [
    ...document.querySelectorAll('[data-slot="skeleton"], .dx-bone'),
  ].map(placeOf);
  later += after;
  rerender(page(there));
  await Promise.resolve();
  return stood;
}

const placeOf = (element: Element) => {
  const { left, top, width, height } = element.getBoundingClientRect();
  return { left, top, width, height };
};
const layerOf = () => document.querySelector<HTMLElement>(".dx-melting");
const pictures = () => [
  ...document.querySelectorAll<HTMLElement>(".dx-melting > i"),
];
/** Where each picture stands in the window. */
const places = () => {
  const from = placeOf(must(layerOf()));
  return pictures().map(({ style }) => ({
    left: from.left + Number.parseFloat(style.left),
    top: from.top + Number.parseFloat(style.top),
    width: Number.parseFloat(style.width),
    height: Number.parseFloat(style.height),
  }));
};
/** What fades in, by its words. */
const fadingIn = () =>
  runs
    .filter(({ entry }) => entry !== layerOf())
    .map(({ entry }) => entry.textContent);

describe("a placeholder that goes", () => {
  it("melts where it stood, every block of it, though the first that goes lets the others move up", async () => {
    const stood = await fills(
      <>
        <Skeleton />
        <div>
          <Bone className="h-4" />
        </div>
        <Skeleton />
      </>,
      <p>10 days late</p>,
    );
    expect(stood).toHaveLength(3);
    expect(places()).toEqual(stood);
    for (const { style } of pictures()) {
      expect(style.backgroundColor).toBe(GREY);
      expect(style.opacity).toBe("1");
    }
    const layer = must(layerOf());
    expect(layer.parentElement).toBe(screen.getByTestId("page"));
    expect(layer).toHaveAttribute("aria-hidden", "true");
    expect(layer.textContent).toBe("");
  });

  it("is over after --motion-slow, eases as --ease-out does, and leaves nothing behind", async () => {
    const tokens = readFileSync(
      path.join(import.meta.dirname, "../../styles/tokens.css"),
      "utf8",
    );
    const token = (name: string) => {
      const [, value = ""] = tokens.split(`--${name}:`);
      return must(value.split(";")[0]).trim();
    };
    await fills(<Skeleton />, <p>10 days late</p>);
    expect(runs).toHaveLength(2);
    for (const { options } of runs) {
      expect(`${String(options.duration)}ms`).toBe(token("motion-slow"));
      expect(options.easing).toBe(token("ease-out"));
    }
    const melting = must(runs.find(({ entry }) => entry === layerOf()));
    expect([melting.first, melting.last]).toEqual([
      { opacity: 1 },
      { opacity: 0 },
    ]);
    // Until it is taken away, it stays as it ended.
    expect(melting.options.fill).toBe("forwards");
    melting.finish();
    expect(layerOf()).toBeNull();
    expect(screen.getByText("10 days late")).toBeVisible();
  });

  it("takes the card around it along as it was drawn, under its blocks", async () => {
    await fills(
      <section
        key="waiting"
        style={{
          border: "1px dashed rgb(1, 2, 3)",
          borderRadius: "16px",
          boxShadow: "rgb(4, 5, 6) 0px 1px 2px",
        }}
      >
        <Skeleton />
      </section>,
      <section key="there">10 days late</section>,
    );
    expect(pictures().map(({ style }) => style.borderWidth)).toEqual([
      "1px",
      "0px",
    ]);
    const { style } = must(pictures()[0]);
    expect(style.borderColor).toBe("rgb(1, 2, 3)");
    expect(style.borderStyle).toBe("dashed");
    expect(style.borderRadius).toBe("16px");
    expect(style.boxShadow).toBe("rgb(4, 5, 6) 0px 1px 2px");
  });

  it.each([
    ["a colour", { backgroundColor: "rgb(1, 2, 3)" }],
    ["a gradient", { backgroundImage: "linear-gradient(red, blue)" }],
  ])("takes a card along that is drawn only with %s", async (_, style) => {
    await fills(
      <section key="waiting" style={style}>
        <Skeleton />
      </section>,
      <section key="there">10 days late</section>,
    );
    expect(pictures()).toHaveLength(2);
    for (const [name, value] of Object.entries(style)) {
      expect(must(pictures()[0]).style).toHaveProperty(
        name,
        value.replace("red, blue", "rgb(255, 0, 0), rgb(0, 0, 255)"),
      );
    }
  });

  it("is drawn as strongly as it was, and only as far as its card let it be seen", async () => {
    const [stood] = await fills(
      <div style={{ opacity: "0.5", overflow: "auto" }}>
        <Skeleton />
      </div>,
      <p>10 days late</p>,
    );
    expect(must(pictures()[0]).style.opacity).toBe("0.5");
    // Every box here is 36 px high and starts 10 px under the one that holds it.
    expect(places()).toEqual([{ ...must(stood), height: 26 }]);
  });

  it("leaves no picture of what nobody saw, nor of the lines of a table", async () => {
    await fills(
      <>
        <div style={{ opacity: "0" }}>
          <Skeleton />
        </div>
        <table>
          <tbody>
            <tr key="waiting" style={{ border: "1px solid" }}>
              <td style={{ border: "1px solid" }}>
                <Skeleton />
              </td>
            </tr>
          </tbody>
        </table>
      </>,
      <table>
        <tbody>
          <tr key="there">
            <td>SO-0082</td>
          </tr>
        </tbody>
      </table>,
    );
    expect(pictures().map(({ style }) => style.borderWidth)).toEqual(["0px"]);
  });

  it.each([
    ["under", "innerHeight", "top"],
    ["beside", "innerWidth", "left"],
  ] as const)(
    "leaves no picture of what stood %s the window, and one of a single pixel in it",
    async (_, size, edge) => {
      const picturesWith = async (pixels: number) => {
        const { rerender, unmount } = render(page(<Skeleton />));
        const block = must(document.querySelector('[data-slot="skeleton"]'));
        vi.stubGlobal(size, placeOf(block)[edge] + pixels);
        later += 60;
        rerender(page(<p>10 days late</p>));
        await Promise.resolve();
        const { length } = pictures();
        unmount();
        return length;
      };
      expect(await picturesWith(0)).toBe(0);
      expect(await picturesWith(1)).toBe(1);
    },
  );

  it("melts in its dialog, not in the page behind it", async () => {
    const dialog = (children: ReactNode) =>
      createPortal(<div role="dialog">{children}</div>, document.body);
    await fills(dialog(<Skeleton />), dialog(<p>10 days late</p>));
    expect(must(layerOf()).parentElement).toBe(screen.getByRole("dialog"));
  });

  it.each([
    ["the person asked for less motion", "reduced"],
    ["nobody looks at the page", "hidden"],
  ])("is gone at once when %s", async (_, why) => {
    if (why === "hidden") {
      vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    } else {
      vi.spyOn(window, "matchMedia").mockImplementation(
        (query) => ({ matches: query.includes("reduce") }) as MediaQueryList,
      );
    }
    await fills(<Skeleton />, <p>10 days late</p>);
    expect(runs).toEqual([]);
    expect(layerOf()).toBeNull();
  });

  it("is gone at once in a browser that cannot animate", async () => {
    Reflect.deleteProperty(Element.prototype, "animate");
    await fills(<Skeleton />, <p>10 days late</p>);
    expect(layerOf()).toBeNull();
    expect(screen.getByText("10 days late")).toBeVisible();
  });

  it("is gone at once when it was hardly drawn, for that would only flicker", async () => {
    await fills(<Skeleton />, <p>10 days late</p>, 0);
    expect(runs).toEqual([]);
  });

  it("does not let anything fade in where nobody could see it yet", async () => {
    await fills(
      <div key="waiting" style={{ opacity: "0" }}>
        <Skeleton />
      </div>,
      <p key="there">10 days late</p>,
    );
    expect(runs).toEqual([]);
  });

  it("is gone at once in the frame around the page, and with its page", async () => {
    const { rerender } = render(
      <>
        <header>
          <Skeleton />
        </header>
        {page(<Skeleton />)}
      </>,
    );
    later = 60;
    rerender(
      <>
        <header>Orders</header>
        <main>
          <p>Another page</p>
        </main>
      </>,
    );
    await Promise.resolve();
    expect(runs).toEqual([]);
    expect(layerOf()).toBeNull();
  });
});

describe("what comes in the place of a placeholder", () => {
  it("fades in, and nothing that was there before does", async () => {
    await fills(
      <>
        <h2>Shipping</h2>
        <Skeleton key="waiting" />
        <p>The goods left on Friday.</p>
      </>,
      <>
        <h2>Shipping</h2>
        <p key="there">10 days late</p>
        <p>The goods left on Friday.</p>
      </>,
    );
    expect(fadingIn()).toEqual(["10 days late"]);
    // From a tenth: it can be read from the first moment.
    expect(runs.map(({ first }) => first)).toContainEqual({
      opacity: 0.1,
      offset: 0,
    });
  });

  it("is nothing where nothing came: only the block melts away", async () => {
    await fills(
      <p>
        <Skeleton />
      </p>,
      <p />,
    );
    expect(pictures()).toHaveLength(1);
    expect(fadingIn()).toEqual([]);
  });

  it("fades in with its place when it is only words", async () => {
    await fills(
      <p>
        <Skeleton />
      </p>,
      <p>10 days late</p>,
    );
    expect(fadingIn()).toEqual(["10 days late"]);
    expect(must(runs.at(-1)).entry.tagName).toBe("P");
  });

  it("does not fade where it says again what was said, nor does the card that holds those words", async () => {
    const card = (body: ReactNode) => (
      <section style={{ border: "1px solid" }}>
        <h2>Lines</h2>
        {body}
      </section>
    );
    await fills(
      <article key="waiting">
        <h1>New order</h1>
        {card(<Skeleton />)}
      </article>,
      <article key="there">
        <h1>New order</h1>
        <p>Not saved yet</p>
        {card(<p>3 lines</p>)}
      </article>,
    );
    expect(fadingIn()).toEqual(["Not saved yet", "3 lines"]);
    // Only the block: a picture of the card would lie over its title.
    expect(pictures().map(({ style }) => style.borderWidth)).toEqual(["0px"]);
  });

  it("does not fade either where words under the block are drawn again by themselves", async () => {
    await fills(
      <>
        <Skeleton />
        <p key="waiting">Synthetic demo data</p>
      </>,
      <>
        <h2>3 lines</h2>
        <p key="there">Synthetic demo data</p>
      </>,
    );
    expect(fadingIn()).toEqual(["3 lines"]);
  });

  it("fades in as one card, though it holds a line or a drawing with no words, as the placeholder did", async () => {
    await fills(
      <article key="waiting">
        <hr />
        <Skeleton />
      </article>,
      <article key="there">
        <hr />
        <p>10 days late</p>
      </article>,
    );
    expect(must(runs.at(-1)).entry.tagName).toBe("ARTICLE");
  });

  it.each([
    [
      "lay under a block",
      <Skeleton key="unseen">
        <b>Mock</b>
      </Skeleton>,
    ],
    [
      "were only for a screen reader",
      <b key="unseen" className="sr-only">
        Mock
      </b>,
    ],
  ])("fades in where the same words %s", async (_, unseen) => {
    await fills(
      <article key="waiting">
        {unseen}
        <Skeleton />
      </article>,
      <article key="there">
        <b>Mock</b>
      </article>,
    );
    expect(fadingIn()).toEqual(["Mock"]);
  });

  it("fades in though another block still waits beside it, which stays as it is", async () => {
    await fills(
      <>
        <Skeleton key="first" />
        <StandIn key="second">Synthetic demo data</StandIn>
      </>,
      <>
        <p key="there">10 days late</p>
        <StandIn key="second">Synthetic demo data</StandIn>
      </>,
    );
    expect(pictures()).toHaveLength(1);
    expect(fadingIn()).toEqual(["10 days late"]);
  });
});
