import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, delay, http } from "msw";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { axeViolations } from "@/test/axe";
import { errorBody } from "@/test/fixtures";
import { held } from "@/test/held";
import { must } from "@/test/must";
import { server } from "@/test/server";
import { watchProgress } from "@/test/watchProgress";
import { AiPanel } from "./AiPanel";
import { loadSettingsWords, renderSettings } from "./settingsTestKit";

beforeAll(loadSettingsWords);

const STATUS = "*/api/v1/ai/status";
const PROBE = "*/api/v1/ai/probe";
const USAGE = "*/api/v1/ai/usage-today";

const TODAY = {
  day: "2026-12-17",
  mock: false,
  readable: true,
  calls: 12,
  callLimit: 200,
  costUsd: "0.4100",
  costLimitUsd: "5.00",
  costEstimated: true,
  priceInputUsdPerMtok: "0.15",
  priceOutputUsdPerMtok: "0.6",
};

function usage(data: object) {
  server.use(http.get(USAGE, () => HttpResponse.json({ data })));
}

// The System admin's panel also asks for today's use; most tests do not care.
beforeEach(() => {
  usage(TODAY);
});

const MOCK = {
  provider: "mock",
  kind: "mock",
  model: "mock-extractor",
  mock: true,
};
const GEMINI = {
  provider: "gemini",
  kind: "openai-compatible",
  model: "gemini-2.5-flash",
  mock: false,
};

function status(data: object) {
  server.use(http.get(STATUS, () => HttpResponse.json({ data })));
}

function probeAnswers(extra: object) {
  server.use(
    http.post(PROBE, () =>
      HttpResponse.json({
        data: {
          ...GEMINI,
          outcome: "ok",
          reasonCode: null,
          latencyMs: 320,
          inputTokens: 18,
          outputTokens: 7,
          attempts: 1,
          ...extra,
        },
      }),
    ),
  );
}

const sendTest = () =>
  screen.getByRole("button", { name: "Send a test request" });

describe("the AI assistant section", () => {
  it("says the answers are scripted, with a Mock AI label, when the mock is in use", async () => {
    status(MOCK);
    renderSettings(<AiPanel />);
    expect(
      await screen.findByText(
        "Scripted sample answers. No real model is used.",
      ),
    ).toBeInTheDocument();
    // The label itself, and not the block that stood for it.
    expect(
      screen.getByText("Mock AI").closest('[data-slot="skeleton"]'),
    ).toBeNull();
  });

  it("keeps the names of its rows while the server is asked, with a block for what each will say", async () => {
    const gate = held();
    server.use(
      http.get(STATUS, async () => {
        await gate.promise;
        return HttpResponse.json(errorBody("INTERNAL_ERROR"), { status: 500 });
      }),
    );
    renderSettings(<AiPanel />);
    expect(screen.getByRole("status")).toHaveTextContent(/\S/);
    const rows = screen.getAllByRole("listitem");
    const names = ["Model in use", "What it can see"];
    expect(rows).toHaveLength(names.length);
    for (const [index, row] of rows.entries()) {
      expect(within(row).getByText(must(names[index]))).toBeVisible();
      expect(row.querySelector('[data-slot="skeleton"]')).not.toBeNull();
    }
    gate.release();
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    // What it can see is said without the server too, and no block is left.
    expect(must(rows[1])).toHaveTextContent(
      "The server's data policy decides what may be sent.",
    );
    expect(
      document.querySelector('[data-slot="skeleton"]'),
    ).not.toBeInTheDocument();
  });

  it("names a real provider and its model", async () => {
    status(GEMINI);
    renderSettings(<AiPanel />);
    expect(await screen.findByText("Google Gemini")).toBeInTheDocument();
    expect(screen.getByText("Model gemini-2.5-flash")).toBeInTheDocument();
    expect(screen.queryByText("Mock AI")).toBeNull();
  });

  it("names Claude and its model", async () => {
    status({
      provider: "anthropic",
      kind: "anthropic",
      model: "claude-opus-5-5",
      mock: false,
    });
    renderSettings(<AiPanel />);
    expect(await screen.findByText("Claude (Anthropic)")).toBeInTheDocument();
    expect(screen.getByText("Model claude-opus-5-5")).toBeInTheDocument();
  });

  it("falls back to the provider's own name when it has no wording yet", async () => {
    status({ ...GEMINI, provider: "someone-new" });
    renderSettings(<AiPanel />);
    expect(await screen.findByText("someone-new")).toBeInTheDocument();
  });

  it("promises synthetic data only when the mock is in use", async () => {
    status(MOCK);
    renderSettings(<AiPanel />);
    expect(
      await screen.findByText(
        "Synthetic demo data only. No real customer or Spectra document is sent to an AI service.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("The server's data policy decides what may be sent."),
    ).toBeNull();
  });

  it("leaves the synthetic-data promise out for a live provider and says who decides", async () => {
    status(GEMINI);
    renderSettings(<AiPanel />);
    expect(
      await screen.findByText(
        "The server's data policy decides what may be sent.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Synthetic demo data only/)).toBeNull();
  });

  it("makes no promise about the data when the status failed", async () => {
    server.use(
      http.get(STATUS, () =>
        HttpResponse.json(errorBody("INTERNAL_ERROR", "trace-ai-0"), {
          status: 500,
        }),
      ),
    );
    renderSettings(<AiPanel />);
    expect(
      await screen.findByText(
        "The server's data policy decides what may be sent.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Synthetic demo data only/)).toBeNull();
  });

  it("shows the trace id of a failed status, and asks again on Try again", async () => {
    let calls = 0;
    server.use(
      http.get(STATUS, () => {
        calls += 1;
        return calls === 1
          ? HttpResponse.json(errorBody("INTERNAL_ERROR", "trace-ai-1"), {
              status: 500,
            })
          : HttpResponse.json({ data: GEMINI });
      }),
    );
    renderSettings(<AiPanel />);
    expect(await screen.findByRole("alert")).toHaveTextContent("trace-ai-1");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Google Gemini")).toBeInTheDocument();
    expect(calls).toBe(2);
  });
});

describe("the test of the connection", () => {
  it("is offered only to a role that manages settings", async () => {
    status(MOCK);
    const support = renderSettings(<AiPanel />, { role: "SUPPORT" });
    await screen.findByText("Mock AI");
    expect(
      screen.queryByRole("button", { name: "Send a test request" }),
    ).toBeNull();
    support.unmount();
    status(MOCK);
    renderSettings(<AiPanel />, { role: "SYSTEM_ADMIN" });
    await screen.findByText("Mock AI");
    expect(sendTest()).toBeEnabled();
  });

  it("reports how long the AI took and what it read and wrote", async () => {
    status(GEMINI);
    probeAnswers({});
    renderSettings(<AiPanel />, { role: "SYSTEM_ADMIN" });
    await screen.findByText("Google Gemini");
    await userEvent.click(sendTest());
    expect(
      await screen.findByText(
        "The AI answered in 320 ms. It read 18 tokens and wrote 7.",
      ),
    ).toBeInTheDocument();
  });

  it("shows the ring until the answer is there, and no tick: nothing was stored", async () => {
    status(GEMINI);
    const answer = held();
    server.use(
      http.post(PROBE, async () => {
        await answer.promise;
        return HttpResponse.json(errorBody("INTERNAL_ERROR", "trace-ai-5"), {
          status: 500,
        });
      }),
    );
    renderSettings(<AiPanel />, { role: "SYSTEM_ADMIN" });
    await screen.findByText("Google Gemini");
    const seen = watchProgress(sendTest());
    await userEvent.click(sendTest());
    expect(sendTest()).toHaveAttribute("data-progress", "working");
    answer.release();
    expect(await screen.findByText(/^The test could not run\./)).toBeVisible();
    expect(seen).toEqual(["at rest", "working", "at rest"]);
  });

  it("leaves the token figures out when there are none", async () => {
    status(GEMINI);
    probeAnswers({ inputTokens: null, outputTokens: null });
    renderSettings(<AiPanel />, { role: "SYSTEM_ADMIN" });
    await screen.findByText("Google Gemini");
    await userEvent.click(sendTest());
    expect(
      await screen.findByText("The AI answered in 320 ms."),
    ).toBeInTheDocument();
  });

  it.each([
    [
      "error",
      "PROVIDER_ERROR",
      "The AI did not answer. Reason: PROVIDER_ERROR.",
    ],
    [
      "refused",
      "POLICY_REFUSED",
      "The request was refused before it was sent. Reason: POLICY_REFUSED.",
    ],
    ["timeout", "TIMEOUT", "The AI took too long to answer. Reason: TIMEOUT."],
    [
      "refused",
      "daily-call-limit",
      "The request was refused because the daily AI limit has been reached. Reason: daily-call-limit.",
    ],
    [
      "refused",
      "daily-usage-unreadable",
      "The request was refused because today's AI usage could not be read. Reason: daily-usage-unreadable.",
    ],
  ])(
    "says what a %s outcome means, with its reason",
    async (outcome, code, words) => {
      status(GEMINI);
      probeAnswers({
        outcome,
        reasonCode: code,
        inputTokens: null,
        outputTokens: null,
        attempts: null,
      });
      renderSettings(<AiPanel />, { role: "SYSTEM_ADMIN" });
      await screen.findByText("Google Gemini");
      await userEvent.click(sendTest());
      expect(await screen.findByText(words)).toBeInTheDocument();
    },
  );

  it("says the key was refused, and not that the AI did not answer, when the provider refuses it", async () => {
    status(GEMINI);
    probeAnswers({
      outcome: "error",
      reasonCode: "ai_key_refused",
      inputTokens: null,
      outputTokens: null,
      attempts: null,
    });
    renderSettings(<AiPanel />, { role: "SYSTEM_ADMIN" });
    await screen.findByText("Google Gemini");
    await userEvent.click(sendTest());
    expect(
      await screen.findByText(
        "The AI service refused the key. Run pnpm ai:key again and paste the key once, then restart the API. Reason: ai_key_refused.",
      ),
    ).toBeInTheDocument();
  });

  it("gives the trace id when the test could not run, and the button stays the retry", async () => {
    status(GEMINI);
    server.use(
      http.post(PROBE, () =>
        HttpResponse.json(errorBody("INTERNAL_ERROR", "trace-ai-2"), {
          status: 500,
        }),
      ),
    );
    renderSettings(<AiPanel />, { role: "SYSTEM_ADMIN" });
    await screen.findByText("Google Gemini");
    await userEvent.click(sendTest());
    expect(
      await screen.findByText("The test could not run. Trace id trace-ai-2."),
    ).toBeInTheDocument();
    expect(sendTest()).toBeEnabled();
  });

  it("still shows the model when the test fails: the two are independent", async () => {
    status(GEMINI);
    server.use(
      http.post(PROBE, () =>
        HttpResponse.json(errorBody("INTERNAL_ERROR", "trace-ai-3"), {
          status: 500,
        }),
      ),
    );
    renderSettings(<AiPanel />, { role: "SYSTEM_ADMIN" });
    await screen.findByText("Google Gemini");
    await userEvent.click(sendTest());
    await screen.findByText(/trace-ai-3/);
    expect(screen.getByText("Google Gemini")).toBeInTheDocument();
  });
});

describe("today's use of the real AI", () => {
  const row = () => screen.findByText("Today's use");

  it("is shown to the System admin, with both figures against their limits as meters", async () => {
    status(GEMINI);
    renderSettings(<AiPanel />, { role: "SYSTEM_ADMIN" });
    await row();
    expect(await screen.findByText("12 of 200 calls")).toBeInTheDocument();
    expect(
      screen.getByText("0.4100 of 5.00 USD (estimated)"),
    ).toBeInTheDocument();
    const calls = screen.getByRole("progressbar", { name: "Calls used today" });
    expect(calls).toHaveAttribute("aria-valuenow", "6");
    expect(
      screen.getByRole("progressbar", { name: "Estimated cost today" }),
    ).toHaveAttribute("aria-valuenow", "8");
  });

  it("keeps what stands under it back until its height is known", async () => {
    status(MOCK);
    renderSettings(<AiPanel />, { role: "SYSTEM_ADMIN" });
    await screen.findByText("Mock AI");
    expect(sendTest().closest("li")).toHaveClass("dx-late");
    expect(
      screen.getByText(
        "The provider and model are set on the server, not here.",
      ),
    ).toHaveClass("dx-late");
    expect(screen.getByText("Model in use").closest("li")).not.toHaveClass(
      "dx-late",
    );
  });

  it("says it is loading while today's use is asked", async () => {
    status(GEMINI);
    server.use(
      http.get(USAGE, async () => {
        await delay("infinite");
        return HttpResponse.json({ data: TODAY });
      }),
    );
    renderSettings(<AiPanel />, { role: "SYSTEM_ADMIN" });
    expect(await screen.findByText("Loading today's use")).toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("has no accessibility violations with both meters drawn", async () => {
    status(GEMINI);
    const { container } = renderSettings(<AiPanel />, { role: "SYSTEM_ADMIN" });
    expect(await screen.findAllByRole("progressbar")).toHaveLength(2);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("is left out for a role that may not manage settings, and is never asked for", async () => {
    let asked = 0;
    server.use(
      http.get(USAGE, () => {
        asked += 1;
        return HttpResponse.json({ data: TODAY });
      }),
    );
    status(GEMINI);
    renderSettings(<AiPanel />, { role: "SUPPORT" });
    await screen.findByText("Google Gemini");
    expect(screen.queryByText("Today's use")).toBeNull();
    expect(asked).toBe(0);
  });

  it("says no limit applies to the mock", async () => {
    status(MOCK);
    usage({ ...TODAY, mock: true, calls: 0, costUsd: "0.0000" });
    renderSettings(<AiPanel />, { role: "SYSTEM_ADMIN" });
    expect(
      await screen.findByText(
        "No limit applies. The mock makes no real calls.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("says cost is not estimated when no prices are set, so the figure is not mistaken for comfort", async () => {
    status(GEMINI);
    usage({ ...TODAY, costEstimated: false, costUsd: "0.0000" });
    renderSettings(<AiPanel />, { role: "SYSTEM_ADMIN" });
    expect(
      await screen.findByText(
        "Cost is not estimated because no prices are set, so only the call limit applies.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/USD \(estimated\)/)).toBeNull();
    expect(screen.getAllByRole("progressbar")).toHaveLength(1);
  });

  it("says real calls are paused when today's use could not be read, and draws no zero", async () => {
    status(GEMINI);
    usage({ ...TODAY, readable: false, calls: 0, costUsd: "0.0000" });
    renderSettings(<AiPanel />, { role: "SYSTEM_ADMIN" });
    expect(
      await screen.findByText(
        "Today's usage could not be read, so real AI calls are paused.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("draws a limit of 0 as full, not as an empty bar", async () => {
    status(GEMINI);
    usage({ ...TODAY, calls: 0, callLimit: 0 });
    renderSettings(<AiPanel />, { role: "SYSTEM_ADMIN" });
    expect(await screen.findByText("0 of 0 calls")).toBeInTheDocument();
    expect(
      screen.getByRole("progressbar", { name: "Calls used today" }),
    ).toHaveAttribute("aria-valuenow", "100");
  });

  it("shows the trace id of a failed read, and asks again on Try again", async () => {
    status(GEMINI);
    let asked = 0;
    server.use(
      http.get(USAGE, () => {
        asked += 1;
        return asked === 1
          ? HttpResponse.json(errorBody("INTERNAL_ERROR", "trace-usage-1"), {
              status: 500,
            })
          : HttpResponse.json({ data: TODAY });
      }),
    );
    renderSettings(<AiPanel />, { role: "SYSTEM_ADMIN" });
    expect(await screen.findByRole("alert")).toHaveTextContent("trace-usage-1");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("12 of 200 calls")).toBeInTheDocument();
  });
});
