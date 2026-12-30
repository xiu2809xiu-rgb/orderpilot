import { describe, expect, it } from "vitest";
import { harness } from "../../../test/support/gateway-harness.js";
import { rulePages } from "../../../test/support/rule-pages.js";
import type { AppConfig } from "../../config/app-config.js";
import { classifyMockScript } from "./classify-mock-script.js";
import { DocumentTypeReader } from "./document-type-reader.js";
import type { DocumentRecord } from "./document-types.js";
import { CLASSIFY_DOCUMENT_FEATURE } from "./domain/extraction/classify-prompt.js";
import { PoPromptRenderer } from "./domain/extraction/po-prompt.js";

const document = { id: "doc-1", attested: true } as unknown as DocumentRecord;
const pages = rulePages([[[8, "PACKING LIST"]]]);
const rendered = (): string => {
  const out = new PoPromptRenderer().render(pages);
  if (!out.ok) throw new Error("not rendered");
  return out.text;
};

function setup(over: { origin?: "synthetic" | "real"; attested?: boolean }) {
  const h = harness();
  h.scripts.register(CLASSIFY_DOCUMENT_FEATURE, classifyMockScript);
  const config = {
    dataOrigin: over.origin ?? "synthetic",
  } as unknown as AppConfig;
  return { h, reader: new DocumentTypeReader(h.gateway, config) };
}

describe("DocumentTypeReader", () => {
  it("asks the gateway with its own feature and version, the server's origin, no actor and no tools", async () => {
    const { h, reader } = setup({});
    const read = await reader.read(document, rendered(), pages, "trace-1");
    expect(h.rows).toHaveLength(1);
    expect(h.rows[0]?.context).toMatchObject({
      feature: "classify-document",
      promptVersion: "classify-document/1",
      // Nobody knows yet what the page prints (#633, ADR 0113).
      classification: "restricted",
      origin: "synthetic",
      actor: null,
      documentId: "doc-1",
      traceId: "trace-1",
    });
    expect(h.asked).toEqual([]);
    expect(read).toMatchObject({
      mock: true,
      promptVersion: "classify-document/1",
      scored: { type: "PACKING_LIST", uncertain: false },
    });
  });

  it.each([
    ["the deployment says real", "real", true],
    ["the upload was not stated synthetic", "synthetic", false],
  ] as const)(
    "sends the origin real when %s, and the policy refuses it before anything is sent",
    async (_why, origin, attested) => {
      const h = harness({
        decision: { allowed: false, rule: "r", reason: "no" },
      });
      h.scripts.register(CLASSIFY_DOCUMENT_FEATURE, classifyMockScript);
      const reader = new DocumentTypeReader(h.gateway, {
        dataOrigin: origin,
      } as unknown as AppConfig);
      await expect(
        reader.read({ ...document, attested }, rendered(), pages, "t"),
      ).rejects.toThrow();
      expect(h.destinationRefusals[0]?.context.origin).toBe("real");
    },
  );
});
