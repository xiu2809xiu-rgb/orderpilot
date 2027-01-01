import { screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { HOME_WORDS } from "@/features/directions/screens/home/homeWords";
import i18n from "@/i18n";
import { queryClient } from "@/lib/query";
import { errorBody, json, sessionFor } from "@/test/fixtures";
import { renderApp } from "@/test/render";
import { authOptionsQuery } from "./signin/useAuthOptions";

// What is asked for together with a page's part. The part does not arrive until
// the last test lets it, so the page itself has asked for nothing before.

const part = vi.hoisted(() => Promise.withResolvers<undefined>());
vi.mock("./pages/LoginPage", async (original) => {
  await part.promise;
  return original();
});
vi.mock(
  "@/features/directions/screens/home/HomeScreen",
  () => new Promise(() => undefined),
);

const loadNamespaces = vi.spyOn(i18n, "loadNamespaces");

beforeEach(() => {
  loadNamespaces.mockClear();
});

const asked = (fetch: ReturnType<typeof renderApp>["fetch"]) =>
  fetch.mock.calls.map(([url]) => url);

describe("Home", () => {
  it("has its words asked for together with its part", async () => {
    renderApp("/", { session: sessionFor("SUPPORT") });
    expect(
      await screen.findByRole("navigation", { name: "Main navigation" }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(loadNamespaces).toHaveBeenCalledWith(HOME_WORDS);
    });
  });
});

describe("the sign-in page", () => {
  it.each(["/login", "/orders"])(
    "has its words and the ways in asked for together with its part, for a visitor of %s",
    async (path) => {
      const { fetch } = renderApp(path);
      await waitFor(() => {
        expect(asked(fetch)).toEqual(["/api/v1/auth/options"]);
        expect(loadNamespaces).toHaveBeenCalledWith("signin");
      });
    },
  );

  it("has neither asked for when somebody is signed in, who is on the way to Home", async () => {
    const { fetch } = renderApp("/login", { session: sessionFor("SUPPORT") });
    await waitFor(() => {
      expect(asked(fetch)).toEqual(["/api/v1/auth/me"]);
    });
    expect(loadNamespaces).not.toHaveBeenCalledWith("signin");
  });

  it("asks again itself when the first answer was a failure", async () => {
    let questions = 0;
    renderApp("/login", {
      answer: (route) => {
        if (route !== "GET /auth/options") return undefined;
        questions += 1;
        return questions === 1
          ? json(500, errorBody("INTERNAL_ERROR"))
          : undefined;
      },
    });
    const { queryKey } = authOptionsQuery;
    await waitFor(() => {
      expect(queryClient.getQueryState(queryKey)?.status).toBe("error");
    });
    part.resolve(undefined);
    expect(
      await screen.findByRole("list", { name: "Demo roles" }),
    ).toBeInTheDocument();
    expect(questions).toBe(2);
  });
});
