import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it } from "vitest";
import { createQueryClient } from "@/lib/query";
import { useSessionStore } from "@/stores/session";
import { errorBody, optionsFixture, sessionFor } from "@/test/fixtures";
import { held } from "@/test/held";
import { server } from "@/test/server";
import { RoleSwitcher } from "./RoleSwitcher";

/** The bar's one button, also where nobody can see or reach it. */
const place = () => screen.queryByRole("button", { hidden: true });
const button = () => screen.queryByRole("button", { name: "Demo role" });

function open(answer: () => Response) {
  const gate = held();
  server.use(
    http.get("*/api/v1/auth/options", async () => {
      await gate.promise;
      return answer();
    }),
  );
  render(
    <QueryClientProvider client={createQueryClient()}>
      <MemoryRouter>
        <RoleSwitcher />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return gate.release;
}

beforeEach(() => {
  useSessionStore.setState({
    status: "active",
    session: sessionFor("SUPPORT"),
  });
});

describe("the place of the Demo role button in the top bar", () => {
  it("is kept, unseen and out of reach, until the server says that this is a demo", async () => {
    const release = open(() =>
      HttpResponse.json({ data: optionsFixture(true) }),
    );
    expect(place()).not.toBeNull();
    expect(place()).not.toBeVisible();
    expect(place()).toBeDisabled();
    expect(button()).toBeNull();

    release();
    await waitFor(() => {
      expect(button()).toBeVisible();
    });
    expect(button()).toBeEnabled();
  });

  it.each([
    [
      "this is no demo",
      () => HttpResponse.json({ data: optionsFixture(false) }),
    ],
    [
      "nothing it can use",
      () =>
        HttpResponse.json(errorBody("INTERNAL_ERROR", "t-1"), { status: 500 }),
    ],
  ])("is given up when the server says %s", async (_what, answer) => {
    const release = open(answer);
    expect(place()).not.toBeNull();
    release();
    await waitFor(() => {
      expect(place()).toBeNull();
    });
  });
});
