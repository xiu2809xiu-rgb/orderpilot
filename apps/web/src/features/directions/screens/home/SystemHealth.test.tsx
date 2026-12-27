import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "i18next";
import { HttpResponse, http } from "msw";
import { beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "@/lib/query";
import { server } from "@/test/server";
import { SystemHealth } from "./SystemHealth";

const STATUS = "*/api/v1/system/checks/status";

function renderHealth() {
  return render(
    <QueryClientProvider client={createQueryClient()}>
      <SystemHealth />
    </QueryClientProvider>,
  );
}

describe("SystemHealth", () => {
  beforeAll(async () => {
    await i18n.loadNamespaces(["home", "components"]);
  });

  it("answers in one large sentence, and names each service under it", async () => {
    server.use(
      http.get(STATUS, () =>
        HttpResponse.json({
          data: [
            { name: "database", status: "up", durationMs: 3 },
            { name: "redis", status: "up", durationMs: 4 },
          ],
        }),
      ),
    );
    renderHealth();
    expect(await screen.findByText("Every service is up")).toHaveClass(
      "home-lead",
    );
    // Up is green, in words and in colour.
    for (const name of ["Database: up", "Cache and job queue: up"]) {
      expect(screen.getByText(name).querySelector("svg")).toHaveClass(
        "text-success",
      );
    }
  });

  it("says how many are down, and checks again when asked", async () => {
    let calls = 0;
    server.use(
      http.get(STATUS, () => {
        calls += 1;
        return HttpResponse.json({
          data: [
            { name: "database", status: "up", durationMs: 3 },
            { name: "storage", status: "down", durationMs: 2000 },
          ],
        });
      }),
    );
    renderHealth();
    expect(await screen.findByText("1 service is down")).toHaveClass(
      "home-lead",
    );
    // The words, the icon and the colour must agree.
    expect(
      screen.getByText("Document storage: down").querySelector("svg"),
    ).toHaveClass("text-destructive", "lucide-circle-x");
    expect(screen.getByText("Database: up").querySelector("svg")).toHaveClass(
      "text-success",
      "lucide-circle-check",
    );

    await userEvent.click(screen.getByRole("button", { name: "Check again" }));
    await screen.findByText("1 service is down");
    expect(calls).toBe(2);
  });

  it("cannot be asked again while it checks", async () => {
    let letGo: () => void = () => undefined;
    const held = new Promise<void>((done) => {
      letGo = done;
    });
    let calls = 0;
    server.use(
      http.get(STATUS, async () => {
        calls += 1;
        if (calls > 1) await held;
        return HttpResponse.json({
          data: [{ name: "database", status: "up", durationMs: 3 }],
        });
      }),
    );
    renderHealth();
    const again = await screen.findByRole("button", { name: "Check again" });
    expect(again).toBeEnabled();
    await userEvent.click(again);
    expect(again).toBeDisabled();
    letGo();
    await waitFor(() => {
      expect(again).toBeEnabled();
    });
  });

  it("names a service it has no words for as the server does", async () => {
    server.use(
      http.get(STATUS, () =>
        HttpResponse.json({
          data: [{ name: "mail", status: "down", durationMs: 3 }],
        }),
      ),
    );
    renderHealth();
    expect(await screen.findByText("mail: down")).toBeVisible();
  });
});
