import {
  AI_PROVIDERS,
  CLASSIFICATIONS,
  DATA_ORIGINS,
  type AiDestinationRequest,
  type AiDestinationRule,
  type ReadableDocumentType,
} from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import {
  ScriptedProvider,
  answer,
  harness,
} from "../../../test/support/gateway-harness.js";
import { rulePages } from "../../../test/support/rule-pages.js";
import type { AppConfig } from "../../config/app-config.js";
import { AiDestinationRefusedError } from "../ai/domain/ai-errors.js";
import {
  DEFAULT_AI_RULES,
  decideAiDestination,
} from "../governance/domain/ai-destination-policy.js";
import { DocumentFieldsReader } from "./document-fields-reader.js";
import { DocumentTypeReader } from "./document-type-reader.js";
import type { DocumentRecord } from "./document-types.js";

// A page that may print bank details, on its way to a model (#633, ADR 0113):
// the readers of this folder, the gateway and area 4's policy together. The
// account is made up.

const ACCOUNT = "0000 0000 0001";
const document = { id: "doc-1", attested: true } as unknown as DocumentRecord;
const pages = rulePages([[[8, `Account No.: ${ACCOUNT}`]]]);
const TEXT = `[s1] Account No.: ${ACCOUNT}`;

/** Area 4's rules as if it had one day let real data of every kind go to every provider. */
const WIDENED: readonly AiDestinationRule[] = AI_PROVIDERS.map((provider) => ({
  provider,
  origins: [...DATA_ORIGINS],
  classifications: [...CLASSIFICATIONS],
}));

function setup(rules: readonly AiDestinationRule[]) {
  // An answer no reader can use is enough: what counts is whether anything was sent.
  const provider = new ScriptedProvider([answer("{}")]);
  const h = harness({
    provider,
    decide: (request: AiDestinationRequest) =>
      decideAiDestination(request, rules),
  });
  const config = { dataOrigin: "real" } as unknown as AppConfig;
  const types = new DocumentTypeReader(h.gateway, config);
  const fields = new DocumentFieldsReader(h.gateway, config);
  const read = (type: ReadableDocumentType | null): Promise<unknown> =>
    type === null
      ? types.read(document, TEXT, pages, "t")
      : fields.read(document, type, TEXT, pages, "t");
  return { h, provider, read };
}

describe("a real page that may print bank details", () => {
  it.each([null, "PROFORMA_INVOICE", "SALES_INVOICE"] as const)(
    "is sent to no model when its type is %s, even once a rule lets real data go",
    async (type) => {
      const { h, provider, read } = setup(WIDENED);
      await expect(read(type)).rejects.toBeInstanceOf(
        AiDestinationRefusedError,
      );
      expect(provider.requests).toEqual([]);
      expect(h.destinationRefusals).toHaveLength(1);
      expect(h.destinationRefusals[0]?.rule).toBe("real-restricted-data");
    },
  );

  it.each(["CUSTOMER_PO", "PACKING_LIST"] as const)(
    "is what is refused, not every real page: a %s goes once a rule lets it",
    async (type) => {
      const { provider, read } = setup(WIDENED);
      await expect(read(type)).rejects.not.toBeInstanceOf(
        AiDestinationRefusedError,
      );
      expect(provider.requests.length).toBeGreaterThan(0);
    },
  );

  it("goes nowhere today, whatever its type", async () => {
    for (const type of [null, "CUSTOMER_PO", "PROFORMA_INVOICE"] as const) {
      const { h, provider, read } = setup(DEFAULT_AI_RULES);
      await expect(read(type)).rejects.toBeInstanceOf(
        AiDestinationRefusedError,
      );
      expect(provider.requests).toEqual([]);
      expect(h.destinationRefusals[0]?.rule).toBe("synthetic-data-only");
    }
  });
});
