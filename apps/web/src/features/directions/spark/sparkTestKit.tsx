import {
  sparkSourceSchema,
  type SparkAskResult,
  type SparkConversation,
  type SparkFound,
  type SparkMessage,
  type SparkSource,
} from "@orderpilot/shared";
import { render, screen, within } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { MemoryRouter, Route, Routes } from "react-router";
import { vi } from "vitest";
import i18n from "@/i18n";
import { queryClient } from "@/lib/query";
import { useSessionStore } from "@/stores/session";
import { sessionFor } from "@/test/fixtures";
import { server } from "@/test/server";
import SparkPanel from "./SparkPanel";

// The shared words of the Spark panel's tests: a Spark API on MSW, and the
// panel on a route, with a role signed in.

export const CONVERSATION_ID = "11111111-1111-4111-8111-111111111111";
const NOW = "2026-12-10T09:00:00.000Z";

let counter = 0;
const uuid = (): string =>
  `00000000-0000-4000-8000-${String(++counter).padStart(12, "0")}`;

export function message(over: Partial<SparkMessage> = {}): SparkMessage {
  return {
    id: uuid(),
    conversationId: CONVERSATION_ID,
    seq: 1,
    role: "ASSISTANT",
    status: "OK",
    text: "",
    sources: [],
    opens: [],
    steps: [],
    provider: { provider: "mock", model: "mock-llm", mock: true },
    errorCode: null,
    createdAt: NOW,
    ...over,
  };
}

/** A packing list that a search found, as the server sends it. */
export function foundPaper(
  id: string,
  over: Partial<SparkFound> = {},
): SparkSource {
  const name = over.name ?? `synthetic packing list ${id}.pdf`;
  return sparkSourceSchema.parse({
    kind: "document",
    id,
    label: `Document ${name}`,
    found: {
      name,
      type: "PACKING_LIST",
      documentNo: "PK-5512",
      poNo: "PO 4500123",
      company: "Quillon Trading Pte Ltd",
      foundParts: [],
      close: false,
      readByAi: false,
      ...over,
    },
  });
}

export function conversation(
  over: Partial<SparkConversation> = {},
): SparkConversation {
  return {
    id: CONVERSATION_ID,
    title: null,
    createdAt: NOW,
    updatedAt: NOW,
    messageCount: 2,
    ...over,
  };
}

/** The stored question and the answer the API returns for it. */
export function result(
  question: string,
  answer: Partial<SparkMessage> = {},
): SparkAskResult {
  return {
    question: message({ role: "USER", text: question, provider: null }),
    answer: message({ seq: 2, ...answer }),
  };
}

export function problemBody(code: string, traceId = "trace-spark-1") {
  return { error: { code, message: "server words", details: null, traceId } };
}

/** What the fake API was asked, in order. */
export interface Calls {
  created: number;
  /** How often the dictation rule was asked. */
  rule: number;
  asked: { conversationId: string; question: string }[];
  /** Set when a request of the question route was aborted by the browser. */
  aborted: boolean;
}

interface Serve {
  /** What the question route answers. Default: a plain answer. */
  ask?: (question: string, calls: Calls) => Response | Promise<Response>;
  list?: SparkConversation[] | Response;
  read?: (id: string) => Response | Promise<Response>;
  /** What the dictation rule says. Default: the speech service may be offered. "fail" answers 500. */
  dictation?: boolean | "fail";
}

/** An answer that never comes: the person has the time to press Stop. */
export const never = (): Promise<Response> => new Promise(() => undefined);

/** The id the nth conversation made in a test gets. */
export const conversationIdOf = (n: number): string =>
  `11111111-1111-4111-8111-${String(n).padStart(12, "0")}`;

/** Serves the Spark routes on the test server and records what they were asked. */
export function serveSpark(serve: Serve = {}): Calls {
  const calls: Calls = { created: 0, rule: 0, asked: [], aborted: false };
  server.use(
    http.get("*/api/v1/spark/dictation", () => {
      calls.rule += 1;
      return serve.dictation === "fail"
        ? HttpResponse.json(problemBody("INTERNAL_ERROR"), { status: 500 })
        : HttpResponse.json({
            data: { browserService: serve.dictation ?? true },
          });
    }),
    http.get("*/api/v1/spark/conversations", () =>
      serve.list instanceof Response
        ? serve.list
        : HttpResponse.json({
            data: serve.list ?? [],
            meta: { page: 1, pageSize: 5, total: (serve.list ?? []).length },
          }),
    ),
    http.post("*/api/v1/spark/conversations", () => {
      calls.created += 1;
      return HttpResponse.json(
        { data: conversation({ id: conversationIdOf(calls.created) }) },
        { status: 201 },
      );
    }),
    http.get("*/api/v1/spark/conversations/:id", ({ params }) =>
      serve.read
        ? serve.read(String(params.id))
        : HttpResponse.json(
            { data: { conversation: conversation(), messages: [] } },
            { status: 200 },
          ),
    ),
    http.post(
      "*/api/v1/spark/conversations/:id/messages",
      async ({ params, request }) => {
        const body = (await request.json()) as { question: string };
        calls.asked.push({
          conversationId: String(params.id),
          question: body.question,
        });
        request.signal.addEventListener("abort", () => {
          calls.aborted = true;
        });
        return serve.ask
          ? serve.ask(body.question, calls)
          : HttpResponse.json(
              { data: result(body.question, { text: "An answer." }) },
              { status: 201 },
            );
      },
    ),
  );
  return calls;
}

/** The test runner asks for reduced motion: the words arrive whole, so tests wait for roles and not timers. */
export function reduceMotion() {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("reduce"),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

export async function loadSparkWords() {
  await i18n.loadNamespaces([
    "directions",
    "directions-spark",
    "directions-parts",
    "components",
    "documents",
  ]);
}

/** A person signed in, and nothing the last test fetched left in the cache. */
export function signIn(role: Parameters<typeof sessionFor>[0] = "SUPPORT") {
  queryClient.clear();
  // A failing list answers at once instead of being asked again for seconds.
  queryClient.setQueryDefaults(["spark"], { retry: false });
  useSessionStore.setState({ status: "active", session: sessionFor(role) });
}

export function panel(onOpenChange = vi.fn()) {
  return render(
    <MemoryRouter initialEntries={["/directions/spectra/home"]}>
      <Routes>
        <Route
          path="/directions/:direction/:screen"
          element={<SparkPanel open onOpenChange={onOpenChange} />}
        />
        <Route path="/orders/:no" element={<p data-testid="order-page" />} />
      </Routes>
    </MemoryRouter>,
  );
}

export const openPanel = () => screen.findByRole("dialog", { name: "Spark" });

/** The name of a stored conversation's row: what a press does, its title, and when it was last used. */
export const rowOf = (title: string, when = "") => ({
  name: (name: string) =>
    name.startsWith(`Open the conversation: ${title} `) && name.endsWith(when),
});

/**
 * Queries inside the conversation's list. A result is also said aloud in the
 * panel's live region, in the same words, so a query on the whole panel may
 * find a line twice: the list is where it is drawn.
 */
export const thread = (dialog: HTMLElement) =>
  within(within(dialog).getByRole("list", { name: "Conversation with Spark" }));
