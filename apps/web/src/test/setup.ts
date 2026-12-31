import "@testing-library/jest-dom/vitest";
import { cleanup, configure, getConfig } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, vi } from "vitest";
import { useToastStore } from "@/components/common/toast";
import i18n, { i18nReady } from "@/i18n";
import { fakePdf } from "./fakePdfjs";
import { FakeResizeObserver } from "./fakeResizeObserver";
import { server } from "./server";

// jsdom cannot run pdf.js, and its worker is a file Vite emits: both are stood
// in for here, so a screen that draws a document is tested for what it asks of
// pdf.js. A test steers the stand-in through fakePdf (fakePdfjs.ts).
vi.mock("pdfjs-dist/legacy/build/pdf.mjs", async () => {
  const { fakePdfjsModule } = await import("./fakePdfjs");
  return fakePdfjsModule;
});
vi.mock("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url", () => ({
  default: "/assets/pdf.worker.min-test.js",
}));

// `findBy` and `waitFor` go on as soon as the page has changed. Unless a click
// or a key press caused that change, React runs its effects, a focus for example,
// in a turn of their own, and on a busy machine a test could look at the page
// before that. React queued its turn before we queue ours, so ours comes after it.
// `user-event` goes through the same wrapper.
const nextTurn = globalThis.setImmediate;
const library = getConfig();

configure({
  // Page tests time out under the full parallel run, so wait longer for async UI.
  asyncUtilTimeout: 5_000,
  asyncWrapper: async (wait) => {
    const result: unknown = await library.asyncWrapper(wait);
    await new Promise<void>((resolve) => {
      nextTurn(resolve);
    });
    return result;
  },
});

// Tests that name no handler keep their own fetch stubs: bypass lets anything
// unhandled through, and a stub replaces the patched fetch anyway.
beforeAll(async () => {
  server.listen({ onUnhandledFrame: "bypass" });
  await i18nReady;
  // The common components read this namespace; load it so tests render at once.
  await i18n.loadNamespaces(["components", "gallery"]);
});

afterAll(() => {
  server.close();
});

afterEach(() => {
  server.resetHandlers();
  FakeResizeObserver.reset();
  fakePdf.reset();
  cleanup();
  // The toast store is module state, and a toast only leaves when its card's
  // six-second timer fires. cleanup() unmounts the card and cancels that timer,
  // so without this the toasts of one test show up in the next one's render.
  useToastStore.setState({ items: [] });
  vi.unstubAllGlobals();
});

// jsdom has no layout, matchMedia, ResizeObserver or scrollIntoView.
Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
  }),
});

// Silent unless a test gives it a width (fakeResizeObserver.ts).
window.ResizeObserver = FakeResizeObserver;
window.HTMLElement.prototype.scrollIntoView = () => undefined;
// Words have no width unless a test gives them one.
window.Range.prototype.getBoundingClientRect = () => new DOMRect();
window.HTMLElement.prototype.hasPointerCapture = () => false;
window.HTMLElement.prototype.releasePointerCapture = () => undefined;
// axe asks for a canvas to measure some colours; jsdom has none.
HTMLCanvasElement.prototype.getContext = () => null;
