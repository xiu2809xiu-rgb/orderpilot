import { DOCUMENT_TYPES_READ_NOW } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { readsNow, readsNowNames, typeNoteOf } from "./typeNote";

const facts = (over: Partial<Parameters<typeof typeNoteOf>[0]> = {}) => ({
  type: "CUSTOMER_PO" as const,
  decided: false,
  confirmed: false,
  fieldsReadAs: null,
  ...over,
});

describe("which types are read now, by the list the server reads", () => {
  it("is every type in DOCUMENT_TYPES_READ_NOW and no other", () => {
    for (const type of [
      "CUSTOMER_PO",
      "PROFORMA_INVOICE",
      "SALES_INVOICE",
      "PACKING_LIST",
      "AWB",
      "BILL_OF_LADING",
      "OTHER",
    ] as const) {
      expect(readsNow(type), type).toBe(
        (DOCUMENT_TYPES_READ_NOW as readonly string[]).includes(type),
      );
    }
  });
});

describe("the words that name the types read now", () => {
  it("names every type in DOCUMENT_TYPES_READ_NOW, in the list's order, and no other", () => {
    const names = readsNowNames("en", (type) => `<${type}>`);
    expect(names).toBe(
      new Intl.ListFormat("en", { type: "conjunction" }).format(
        DOCUMENT_TYPES_READ_NOW.map((type) => `<${type}>`),
      ),
    );
    expect(names.match(/<[A-Z_]+>/g)).toEqual(
      DOCUMENT_TYPES_READ_NOW.map((type) => `<${type}>`),
    );
  });
});

describe("the note under the type card", () => {
  it("says a draft of a type that is read waits for a person's decision", () => {
    expect(typeNoteOf(facts()).key).toBe("draft");
  });

  it("says a decided type whose fields were read as another cannot be confirmed", () => {
    expect(
      typeNoteOf(facts({ decided: true, fieldsReadAs: "PROFORMA_INVOICE" })),
    ).toEqual({
      key: "readAsOther",
      type: "CUSTOMER_PO",
      readAs: "PROFORMA_INVOICE",
    });
  });

  it("says a decided type with no fields has none read, or was confirmed before they were", () => {
    expect(typeNoteOf(facts({ decided: true })).key).toBe("notRead");
    expect(typeNoteOf(facts({ decided: true, confirmed: true })).key).toBe(
      "confirmedNoFields",
    );
  });

  it("says a type with no reader is not read yet, and a document of no known type is for the person to name", () => {
    expect(typeNoteOf(facts({ type: "AWB" })).key).toBe("other");
    expect(
      typeNoteOf(facts({ type: "BILL_OF_LADING", decided: true })).key,
    ).toBe("other");
    expect(typeNoteOf(facts({ type: "OTHER" })).key).toBe("unknown");
  });
});
