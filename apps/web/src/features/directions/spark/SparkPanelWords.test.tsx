import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18next from "i18next";
import { HttpResponse } from "msw";
import { Suspense, useEffect } from "react";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import i18n from "@/i18n";
import SparkPanel from "./SparkPanel";
import {
  conversation,
  foundPaper,
  loadSparkWords,
  message,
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
 * A set of words of its own, because the app's has every file by now. Each
 * file comes a moment after something has asked for it, as over a network.
 */
async function wordsOnDemand() {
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
        setTimeout(() => {
          done(null, i18n.getResourceBundle(language, namespace) as object);
        }, 0);
      },
    })
    .init({ lng: "en", fallbackLng: "en", ns: [] });
  return words;
}

// The list of earlier conversations says "2 days ago" with the words of the
// shared parts, and a paper that Spark found reads as on the Documents page.
// When such a row was the first to ask for its words, React took the whole
// open panel away until the file had come.
it("never leaves the screen again to wait for words, once it is there", async () => {
  reduceMotion();
  signIn("SUPPORT");
  serveSpark({
    list: [conversation({ title: "HP monitors" })],
    read: () =>
      HttpResponse.json({
        data: {
          conversation: conversation(),
          messages: [
            message({ role: "USER", text: "Find PK-5512", provider: null }),
            message({ seq: 2, sources: [foundPaper("a")] }),
          ],
        },
      }),
  });
  const words = await wordsOnDemand();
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
  await openPanel();
  const earlier = await screen.findByRole("button", rowOf("HP monitors"));
  expect(away).toHaveBeenCalledTimes(1);
  await userEvent.click(earlier);
  const found = await screen.findByRole("list", { name: "Documents found" });
  expect(within(found).getByText("PK-5512")).toBeVisible();
  expect(away).toHaveBeenCalledTimes(1);
});
