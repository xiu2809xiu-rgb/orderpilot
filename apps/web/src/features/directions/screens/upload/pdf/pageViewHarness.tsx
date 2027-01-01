import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeAll, vi } from "vitest";
import i18n from "@/i18n";
import { createQueryClient } from "@/lib/query";
import { fakePdf } from "@/test/fakePdfjs";
import { FakeResizeObserver } from "@/test/fakeResizeObserver";
import { STORED_ID } from "../uploadHarness";
import { PageView } from "./PageView";

/** The words of the page view live in the intake namespace. */
export function loadPageViewWords() {
  beforeAll(async () => {
    await i18n.loadNamespaces(["directions", "directions-intake"]);
  });
}

/** Mounts the view for the stand-in document, in a box 480 px wide unless said. */
export function mountView(
  options: {
    name?: string;
    width?: number | null;
    client?: QueryClient;
    /** How many pages the document's own record says it has. */
    total?: number;
    page?: number;
    onPage?: (page: number) => void;
    layer?: (pageNo: number) => ReactNode;
  } = {},
) {
  FakeResizeObserver.width = options.width === undefined ? 480 : options.width;
  const client = options.client ?? createQueryClient();
  const viewAt = (page: number | undefined) => (
    <QueryClientProvider client={client}>
      <PageView
        documentId={STORED_ID}
        name={options.name ?? "po.pdf"}
        total={options.total}
        page={page}
        onPage={options.onPage}
        layer={options.layer}
      />
    </QueryClientProvider>
  );
  const view = render(viewAt(options.page));
  /** Turns to a page as its parent does, when somebody chooses a field on it. */
  const turnTo = (page: number) => {
    view.rerender(viewAt(page));
  };
  return { client, turnTo, ...view };
}

/** The box the page is drawn in. */
export const sheet = (): HTMLElement => {
  const found = document.querySelector<HTMLElement>('[data-slot="page-sheet"]');
  if (!found) throw new Error("the page box is not on screen");
  return found;
};

export const canvas = (): HTMLCanvasElement => {
  const found = document.querySelector("canvas");
  if (!found) throw new Error("there is no canvas");
  return found;
};

export const outlines = (): HTMLElement[] => [
  ...document.querySelectorAll<HTMLElement>(".dx-pdf-outline"),
];

/** What the page scrolls in when it is zoomed. */
export const frame = (): HTMLElement => {
  const found = document.querySelector<HTMLElement>('[data-slot="page-frame"]');
  if (!found) throw new Error("the page's frame is not on screen");
  return found;
};

/** What was asked of pdf.js for the page itself, without the small pages of the rail. */
export const pageRenders = () =>
  fakePdf.renders.filter((one) => !one.canvas?.closest('[role="radio"]'));

/** What was asked of pdf.js for the small pages of the rail. */
export const smallRenders = () =>
  fakePdf.renders.filter((one) => one.canvas?.closest('[role="radio"]'));

/** Gives every canvas a context that a drawing can be copied to, which jsdom has not. Undo it with `vi.restoreAllMocks()`. */
export function letCanvasesCopy() {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage: () => undefined,
  } as unknown as CanvasRenderingContext2D);
}

/** The least width that has room for the small pages beside the page, in px: 28.5rem, or a pixel less as a browser rounds. */
export const WIDE = 455;

/** Gives the viewer a width, which jsdom has not, and its frame another. Undo it with `vi.restoreAllMocks()`. */
export function widthsAre({ viewer = 0, frame = 0 }) {
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(
    function (this: HTMLElement) {
      if (this.classList.contains("dx-viewer")) return viewer;
      return this.dataset.slot === "page-frame" ? frame : 0;
    },
  );
}

/** Waits until the page on screen has been drawn. */
export const drawn = () =>
  waitFor(() => {
    expectDrawn();
  });

function expectDrawn() {
  if (sheet().getAttribute("data-drawn") !== "true") {
    throw new Error("the page is not drawn yet");
  }
}

/** Waits for the failure box, which says why the page is not drawn. */
export const failureTitle = (name: RegExp | string) => screen.findByText(name);
