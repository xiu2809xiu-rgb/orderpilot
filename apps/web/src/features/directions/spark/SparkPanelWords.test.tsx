import { render, screen, within } from "@testing-library/react";
import i18next from "i18next";
import { Suspense, useEffect } from "react";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import i18n from "@/i18n";
import SparkPanel from "./SparkPanel";
import {
  conversation,
  loadSparkWords,
  openPanel,
  reduceMotion,
  rowOf,
  serveSpark,
  signIn,
} from "./sparkTestKit";

beforeAll(loadSparkWords);

afterEach(() => {
  vi.unstubAllGlobals();
});

/**
 * A set of words of its own, because the app's has every file by now. The one
 * that is held comes only when it is let through.
 */
async function wordsWithout(held: string, until: Promise<void>) {
  const words = i18next.createInstance();
  await words
    .use({
      type: "backend" as const,
      init: () => undefined,
      read: (
        language: string,
        namespace: string,
        done: (error: null, found: object) => void,
      ) => {
        void (namespace === held ? until : Promise.resolve()).then(() => {
          done(null, i18n.getResourceBundle(language, namespace) as object);
        });
      },
    })
    .init({ lng: "en", fallbackLng: "en", ns: [] });
  return words;
}

// The list of earlier conversations says "2 days ago" with the words of the
// shared parts, and a paper that Spark found reads as on the Documents page.
// When a list was the first to ask for such words, React took the whole open
// panel away until the file had come.
it.each(["components", "documents"])(
  "never leaves the screen again to wait for the words of %s, once it is there",
  async (held) => {
    reduceMotion();
    signIn("SUPPORT");
    serveSpark({ list: [conversation({ title: "HP monitors" })] });
    let letThemCome: () => void = () => undefined;
    const until = new Promise<void>((done) => {
      letThemCome = done;
    });
    const words = await wordsWithout(held, until);
    const away = vi.fn();
    const Away = () => {
      useEffect(() => {
        away();
      }, []);
      return null;
    };
    render(
      <I18nextProvider i18n={words}>
        <Suspense fallback={<Away />}>
          <MemoryRouter>
            <SparkPanel open onOpenChange={vi.fn()} />
          </MemoryRouter>
        </Suspense>
      </I18nextProvider>,
    );
    // Time for the list to arrive, if the panel has asked for it already.
    await new Promise((done) => setTimeout(done, 150));
    expect(screen.queryByRole("dialog")).toBeNull();
    letThemCome();
    const dialog = await openPanel();
    await within(dialog).findByRole("button", rowOf("HP monitors"));
    expect(away).toHaveBeenCalledTimes(1);
  },
);
