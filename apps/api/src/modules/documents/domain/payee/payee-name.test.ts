import { describe, expect, it } from "vitest";
import { isOurName, nameIn, sameName } from "./payee-name.js";
import { LINE_BREAK } from "./printed-groups.js";

// The name after a label of a payment box (#633, ADR 0113). Every name and
// number here is made up.

describe("the name a text starts with", () => {
  const NAME = "Demo Vendor Pte Ltd";

  it.each([
    ["alone", NAME],
    ["after a colon", `: ${NAME}`],
    ["in quotes", `"${NAME}"`],
    ["after M/s", `M/S. ${NAME}`],
    ["before its address", `${NAME}, 1 Demo Road, Singapore 000001`],
    ["before an address with no comma", `${NAME} 1 Demo Road`],
    ["before a labelled address", `${NAME} ADD: No. 1 Demo Road`],
    ["before an address of words", `${NAME}, Demo Tower, Shenzhen`],
    ["before a P.O. box", `${NAME} P.O. Box 000000, Dubai`],
    ["before its registration number", `${NAME} UEN 000000001A`],
    ["before a number in brackets", `${NAME} [000000000001]`],
    ["before a bracket that is never closed", `${NAME} (Reg. No`],
    ["before a telephone", `${NAME} Tel: 0000 0000`],
    ["before its bank", `${NAME} at Demo Bank`],
    ["before the words of a cheque", `${NAME} or order`],
    ["before the last word of a cheque", `${NAME} only`],
    ["before a dash", `${NAME} - Demo Bank`],
    ["before a new line", `${NAME}${LINE_BREAK}1 Demo Road`],
  ])("is read %s", (_where, text) => {
    expect(nameIn(text)).toBe(NAME);
  });

  it.each([
    "Demo Vendor (S) Pte Ltd",
    "Demo Vendor (Pte) Ltd",
    "Demo Vendor Co., Ltd",
    "Demo Vendor Co (Shenzhen) Limited",
    "Demo Group Supplies Ltd",
    "Demo Company for Trade Ltd",
    "Demo Vendor 21 Pte Ltd",
    "3M Demo Supplies Pte Ltd",
    "PT Demo Vendor Tbk",
    "Demo Vendor Technology",
  ])("%s stays whole", (name) => {
    expect(nameIn(name)).toBe(name);
  });

  it("ends at an address also when it does not end like a company", () => {
    expect(nameIn("Demo Trading, 1 Demo Road, Dubai")).toBe("Demo Trading");
    expect(nameIn("Demo Trading, P.O. Box 000000")).toBe("Demo Trading");
    expect(nameIn("Demo Trading or bearer")).toBe("Demo Trading");
  });

  it.each([
    ["nothing", ""],
    ["signs", " : - "],
    ["an account", "0000 0000 0001"],
    ["two letters", "AB"],
  ])("is none in %s", (_what, text) => {
    expect(nameIn(text)).toBeNull();
  });
});

it("takes two spellings of one company for the same", () => {
  expect(sameName("Demo Vendor Pte. Ltd.")).toBe(
    sameName("DEMO VENDOR PTE LTD"),
  );
  expect(sameName("Demo Vendor Ltd")).not.toBe(sameName("Demo Vendors Ltd"));
});

describe("our own name", () => {
  it.each([
    "Spectra Demo Pte Ltd",
    "Spectra Innovations Pte Ltd",
    "SPECTRA INNOVATIONS (S) PTE. LTD.",
    "Spectra Innovations (Singapore)",
  ])("is %s", (name) => {
    expect(isOurName(name)).toBe(true);
  });

  it.each([
    "Demo Vendor Ltd, for Spectra's PO 7",
    "Spectra Trading Ltd",
    "Spectra Demo Trading (HK) Ltd",
    "Demo Spectra Pte Ltd",
    "",
  ])("is not %j", (name) => {
    expect(isOurName(name)).toBe(false);
  });
});
