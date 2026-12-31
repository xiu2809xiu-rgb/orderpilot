import {
  draftResponseSchema,
  errorEnvelopeSchema,
  formatQuantity,
  salesOrderResponseSchema,
  type Draft,
} from "@orderpilot/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Database } from "../../src/database/database.js";
import {
  LlmProvider,
  type AiStepRequest,
  type AiStepResult,
  type AiStreamPart,
} from "../../src/modules/ai/domain/llm-provider.js";
import { API, call, demoSignIn, type Browser } from "../support/auth.js";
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

  const ask = (mode: "ai" | "blank") =>
    call(t, support, "post", `${API}/drafts`, {
      csrf: true,
      body: {
        kind: "CUSTOMER_REVISE_PO",
        subjectType: "ORDER",
        subjectNo: orderNo,
        mode,
      },
    });
  const written = async (mode: "ai" | "blank"): Promise<Draft> => {
    const res = await ask(mode);
    expect(res.status, res.text).toBe(201);
    return draftResponseSchema.parse(res.body).data;
  };

  const open = async (provider?: LlmProvider): Promise<void> => {
    t = await createTestApp({ AI_MAX_ATTEMPTS: "2" }, [], (builder) =>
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
          "Please send us a revised PO with these quantities. The PO number, the prices and everything else stay as they are.",
          "",
          "Kind regards,",
          "Spectra Innovations",
        ]);
        expect(draft.subject).toBe("Please revise your order PO-REVISE-0001");
      }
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

    it("asks it again, says what is missing, and keeps the answer that has our line", async () => {
      provider.bodies = [
        "Hello, we can supply 5 of the 99,000 you ordered.",
        `Hello,\n- ${line}\nPlease send a revised PO.`,
      ];
      const draft = await written("ai");
      expect(draft.body).toBe(`Hello,\n- ${line}\nPlease send a revised PO.`);
      expect(provider.requests).toHaveLength(2);
      expect(JSON.stringify(provider.requests[0]?.messages)).toContain(line);
      expect(JSON.stringify(provider.requests[1]?.messages)).toContain(
        "body: must hold every line of `canSupply` exactly as it stands",
      );
    });

    it("keeps no draft when it never does, and says that the AI gave no usable answer", async () => {
      const { client } = t.app.get(Database);
      const before = await client.draft.count();
      provider.bodies = ["We can supply 5.", "We can supply 6."];
      const res = await ask("ai");
      expect(errorEnvelopeSchema.parse(res.body).error.code).toBe(
        "UPSTREAM_UNAVAILABLE",
      );
      expect(provider.requests).toHaveLength(2);
      expect(await client.draft.count()).toBe(before);
    });
  });
});
