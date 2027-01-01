import {
  draftListResponseSchema,
  draftResponseSchema,
  errorEnvelopeSchema,
  formatQuantity,
  salesOrderResponseSchema,
  type Draft,
  type DraftKind,
} from "@orderpilot/shared";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { Database } from "../../src/database/database.js";
import {
  LlmProvider,
  type AiStepRequest,
  type AiStepResult,
  type AiStreamPart,
} from "../../src/modules/ai/domain/llm-provider.js";
import { DraftRepository } from "../../src/modules/drafts/draft.repository.js";
import {
  API,
  auditEvents,
  call,
  demoSignIn,
  type Browser,
} from "../support/auth.js";
import {
  enteredOrders,
  type EnteredOrders,
} from "../support/entered-orders.js";
import { resetTestData } from "../support/reset.js";
import { createTestApp, type TestApp } from "../support/test-app.js";

/** Answers with the next text it was given, and keeps what it was asked. */
class ScriptedProvider extends LlmProvider {
  readonly name = "mock" as const;
  readonly kind = "mock" as const;
  readonly model = "scripted-model";
  readonly mock = true;
  readonly requests: AiStepRequest[] = [];
  bodies: string[] = [];

  step(request: AiStepRequest): Promise<AiStepResult> {
    this.requests.push(request);
    const body = this.bodies.shift() ?? "nothing left to say";
    return Promise.resolve({
      text: JSON.stringify({ subject: "Please revise your order", body }),
      model: this.model,
      toolCalls: [],
      inputTokens: 5,
      outputTokens: 5,
      finishReason: "stop",
    });
  }

  async *stream(request: AiStepRequest): AsyncIterable<AiStreamPart> {
    const step = await this.step(request);
    yield { type: "text-delta", text: step.text };
    yield {
      type: "finish",
      model: step.model,
      inputTokens: 5,
      outputTokens: 5,
      finishReason: "stop",
    };
  }
}

/** More than anything we stock, on two lines of one item. */
const QUANTITIES = ["60000", "39000"] as const;

/**
 * The request for a revised PO (#228), for an order that a person entered: the
 * quantities come from its own shortage, whoever writes the words around them.
 */
describe("a request to revise the PO of an order entered here", () => {
  let t: TestApp;
  let support: Browser;
  let orders: EnteredOrders;
  let orderNo: string;
  /** The line the customer has to read. */
  let line: string;

  const start = (kind: DraftKind, mode: "ai" | "blank", requestId = "start") =>
    call(t, support, "post", `${API}/drafts`, {
      csrf: true,
      body: { kind, subjectType: "ORDER", subjectNo: orderNo, mode },
    }).set("X-Request-Id", requestId);
  const ask = (mode: "ai" | "blank", requestId?: string) =>
    start("CUSTOMER_REVISE_PO", mode, requestId);
  const written = async (mode: "ai" | "blank"): Promise<Draft> => {
    const res = await ask(mode);
    expect(res.status, res.text).toBe(201);
    return draftResponseSchema.parse(res.body).data;
  };
  const discard = async ({ id, version }: Draft): Promise<void> => {
    const path = `${API}/drafts/${id}/discard`;
    const res = await call(t, support, "post", path, {
      csrf: true,
      body: { version },
    });
    expect(res.status, res.text).toBe(200);
  };
  /** The drafts of the order, newest first. */
  const listed = async (): Promise<Draft[]> =>
    draftListResponseSchema.parse(
      await orders.get("SUPPORT", `${API}/drafts?subjectNo=${orderNo}`),
    ).data;

  const open = async (provider?: LlmProvider): Promise<void> => {
    t = await createTestApp({ AI_MAX_ATTEMPTS: "3" }, [], (builder) =>
      provider
        ? builder.overrideProvider(LlmProvider).useValue(provider)
        : builder,
    );
    support = await demoSignIn(t, "SUPPORT");
    orders = await enteredOrders(t);
    orderNo = await orders.submit("PO-REVISE-0001", QUANTITIES);
    const { data } = salesOrderResponseSchema.parse(
      await orders.get("SUPPORT", `${API}/orders/${orderNo}`),
    );
    const [first] = data.lines;
    if (!first || !data.shortage) throw new Error("the order is not short");
    // Each line says what the whole order lacks of the item.
    expect(data.lines.map((one) => one.shortBy)).toEqual([
      data.shortage.shortBy,
      data.shortage.shortBy,
    ]);
    line = `${first.description} (${orders.itemNo}): you ordered 99,000, we can supply ${formatQuantity(data.shortage.availableStock)}`;
  };

  describe("with the Mock AI", () => {
    beforeAll(async () => {
      await resetTestData();
      await open();
    }, 180_000);
    afterAll(async () => {
      await t.close();
    });

    it("says what we have of the item in all, whether a person starts it or the AI writes it", async () => {
      for (const mode of ["blank", "ai"] as const) {
        const draft = await written(mode);
        expect(draft.body.split("\n"), mode).toEqual([
          "Hello,",
          "",
          `Thank you for your order PO-REVISE-0001 (our reference ${orderNo}). We do not have enough stock for all of it:`,
          `- ${line}`,
          "",
          "Please send us a revised PO with these quantities, under the same PO number and at the same prices.",
          "",
          "Kind regards,",
          "Spectra Innovations",
        ]);
        expect(draft.subject).toBe("Please revise your order PO-REVISE-0001");
        expect(draft.quantitiesNow).toBeNull();
        await discard(draft);
      }
    });

    it("is one at a time: a second is refused and audited, and another message is not", async () => {
      const first = await written("blank");
      const second = await ask("blank", "second-request");
      expect(second.status).toBe(409);
      expect(errorEnvelopeSchema.parse(second.body).error).toMatchObject({
        code: "CONFLICT",
        details: [{ path: "kind", message: "request_open" }],
      });
      const refusal = (await auditEvents(t)).find(
        (event) => event.traceId === "second-request",
      );
      expect(refusal).toMatchObject({
        action: "draft.refused",
        changes: { rule: "request-open", subjectNo: orderNo },
      });
      expect((await start("CUSTOMER_ORDER_UPDATE", "blank")).status).toBe(201);
      await discard(first);
      await discard(await written("blank"));
    });

    it("is made once when two people ask at the same moment", async () => {
      // The one that holds the lock stores its request only when the other asks
      // for the lock too: by then both have looked for an open one and seen none.
      const drafts = t.app.get(DraftRepository, { strict: false });
      const lock = vi.spyOn(drafts, "lockSubject");
      const store = drafts.create.bind(drafts);
      const create = vi
        .spyOn(drafts, "create")
        .mockImplementation(async (row) => {
          await vi.waitFor(
            () => {
              expect(lock).toHaveBeenCalledTimes(2);
            },
            { timeout: 4_000 },
          );
          return store(row);
        });
      try {
        const both = await Promise.all([ask("blank"), ask("blank")]);
        expect(both.map((res) => res.status).sort()).toEqual([201, 409]);
      } finally {
        create.mockRestore();
        lock.mockRestore();
      }
      for (const draft of await listed()) {
        if (draft.kind === "CUSTOMER_REVISE_PO" && draft.status === "DRAFT") {
          await discard(draft);
        }
      }
    });

    it("says when its quantities are not today's any more, and lets a new one be made beside it", async () => {
      orderNo = await orders.submit("PO-REVISE-0003", QUANTITIES);
      const old = await written("ai");
      expect((await listed()).map((one) => one.quantitiesNow)).toEqual([null]);

      await orders.revise(orderNo, "PO-REVISE-0003", "98000", 1);
      const now = [line.replace("99,000", "98,000")];
      expect((await listed()).map((one) => one.quantitiesNow)).toEqual([now]);
      const one = draftResponseSchema.parse(
        await orders.get("SUPPORT", `${API}/drafts/${old.id}`),
      ).data;
      expect(one).toMatchObject({ body: old.body, quantitiesNow: now });

      const fresh = await written("ai");
      expect(fresh.body).toContain(now[0]);
      expect((await listed()).map((each) => each.quantitiesNow)).toEqual([
        null,
        now,
      ]);
      expect((await ask("blank")).status).toBe(409);

      // The next PO asks for no more than we have.
      await orders.revise(orderNo, "PO-REVISE-0003", "1", 2);
      expect((await listed()).map((each) => each.quantitiesNow)).toEqual([
        [],
        [],
      ]);
    });

    it("asks a person for the list when the stock figures cover the order", async () => {
      orderNo = await orders.submit("PO-REVISE-0002", "1");
      expect((await written("blank")).body).toContain(
        "\n- (List the items and the quantities available here.)\n",
      );
    });
  });

  describe("with a model that writes its own figures", () => {
    const provider = new ScriptedProvider();

    beforeAll(async () => {
      await resetTestData();
      await open(provider);
    }, 180_000);
    beforeEach(() => {
      provider.requests.length = 0;
    });
    afterAll(async () => {
      await t.close();
    });

    it("asks it again, says what is wrong, and keeps the answer that has our line and no other figure", async () => {
      provider.bodies = [
        "Hello, we can supply 5 of the 99,000 you ordered.",
        `Hello,\n- ${line}\nThe other 8 follow in 2 weeks.`,
        `Hello,\n- ${line}\nPlease send a revised PO.`,
      ];
      const draft = await written("ai");
      expect(draft.body).toBe(`Hello,\n- ${line}\nPlease send a revised PO.`);
      const [first, second, third] = provider.requests.map((request) =>
        JSON.stringify(request.messages),
      );
      expect(provider.requests).toHaveLength(3);
      expect(first).toContain(line);
      expect(second).toContain(
        "body: must hold every line of `canSupply` exactly as it stands",
      );
      expect(third).toContain(
        "body: must hold no figure that the data block does not give",
      );
    });

    it("is not asked while a request is open", async () => {
      expect((await ask("ai")).status).toBe(409);
      expect(provider.requests).toHaveLength(0);
    });

    it("keeps no draft when it never does, and says that the AI gave no usable answer", async () => {
      for (const draft of await listed()) await discard(draft);
      const { client } = t.app.get(Database);
      const before = await client.draft.count();
      provider.bodies = [5, 6, 7].map((n) => `We can supply ${String(n)}.`);
      const res = await ask("ai");
      expect(errorEnvelopeSchema.parse(res.body).error.code).toBe(
        "UPSTREAM_UNAVAILABLE",
      );
      expect(provider.requests).toHaveLength(3);
      expect(await client.draft.count()).toBe(before);
    });
  });
});
