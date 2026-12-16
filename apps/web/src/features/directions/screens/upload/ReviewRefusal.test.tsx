import { DOCUMENT_REVIEW_REFUSALS } from "@orderpilot/shared";
import { render, screen } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";
import { loadWords } from "./reviewMount";
import { ReviewRefusal } from "./ReviewRefusal";
import { foundField } from "./fieldsHarness";
import type { Refusal } from "./refusalCode";

beforeAll(loadWords);

const refusal = (code: Refusal["code"]): Refusal => ({
  scope: "document",
  key: "document",
  code,
  paths: [],
  error: null,
});

describe("the words of every refusal code", () => {
  it.each(DOCUMENT_REVIEW_REFUSALS)(
    "says %s in plain words, never as the code or a key",
    (code) => {
      render(
        <ReviewRefusal
          refusal={refusal(code)}
          fields={[foundField()]}
          warnings={["not_a_po"]}
          id="why"
        />,
      );
      const text = screen.getByRole("alert").textContent;
      expect(text.length).toBeGreaterThan(10);
      expect(text).not.toContain(code);
      expect(text).not.toContain("found.refusal");
      expect(text).not.toContain("{{");
    },
  );
});
