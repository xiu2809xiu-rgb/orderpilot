import { describe, expect, it } from "vitest";
import {
  rulePages,
  type RuleRowSpec,
} from "../../../../../test/support/rule-pages.js";
import { PayeeRules, type GivenDetails } from "./payee-rules.js";
import { PaymentBoxReader } from "./payment-box-reader.js";

// Who a proforma invoice asks to be paid, and what a person may answer about
// it (#633, ADR 0113). Every account here is made up.

const ACCOUNT = "0000 0000 0001";
const rules = new PayeeRules();
const boxOf = (...rows: RuleRowSpec[]) =>
  new PaymentBoxReader().read(rulePages(rows));

describe("whose paper it looks like", () => {
  const paper = (madeOutToUs: boolean, payeeIsUs: boolean) => ({
    madeOutToUs,
    payeeIsUs,
    payeeFromPicture: false,
  });
  const OURS = paper(false, true);
  const THEIRS = paper(true, false);
  const SILENT = paper(false, false);
  const BOTH = paper(true, true);

  it("suggests a vendor's when Spectra is asked to pay, and our own when Spectra is to be paid", () => {
    expect(rules.suggested(THEIRS)).toBe("VENDOR");
    expect(rules.suggested(OURS)).toBe("OWN");
    expect(rules.suggested(SILENT)).toBeNull();
    expect(rules.suggested(BOTH)).toBeNull();
  });

  it("takes our own as the answer unless Spectra is asked to pay somebody else", () => {
    expect(rules.mayBeOurs(THEIRS)).toBe(false);
    expect(rules.mayBeOurs(OURS)).toBe(true);
    expect(rules.mayBeOurs(SILENT)).toBe(true);
    expect(rules.mayBeOurs(BOTH)).toBe(true);
  });

  it("asks nobody about our own paper, and somebody about every other", () => {
    expect(rules.isLeft(null, OURS)).toBe(false);
    for (const other of [THEIRS, SILENT, BOTH]) {
      expect(rules.isLeft(null, other)).toBe(true);
      expect(rules.isLeft("VENDOR", other)).toBe(false);
    }
    for (const other of [OURS, SILENT, BOTH]) {
      expect(rules.isLeft("OWN", other)).toBe(false);
    }
  });

  it("asks again when a paper decided as our own turns out to be made out to Spectra", () => {
    expect(rules.isLeft("OWN", THEIRS)).toBe(true);
  });

  it("asks about our own when a model read the payee from a picture", () => {
    const scanned = { ...OURS, payeeFromPicture: true };
    expect(rules.suggested(scanned)).toBe("OWN");
    expect(rules.isLeft(null, scanned)).toBe(true);
    expect(rules.isLeft("OWN", scanned)).toBe(false);
  });
});

describe("a vendor's bank details as a person gives them", () => {
  const PRINTED = boxOf([[8, `Account no: ${ACCOUNT}, SWIFT: DEMOZZ00XXX`]]);
  const READ: GivenDetails = {
    bankAccountNo: { how: "READ" },
    swiftCode: { how: "READ" },
    iban: { how: "NONE" },
  };

  it("takes the printed ones as printed, and none where none is", () => {
    expect(rules.judge(READ, PRINTED)).toEqual({
      ok: true,
      raw: { bankAccountNo: ACCOUNT, swiftCode: "DEMOZZ00XXX" },
      notes: { bankAccountNo: "READ", swiftCode: "READ", iban: "NONE" },
    });
  });

  it("takes a typed one, and notes when it is not the one the page prints", () => {
    const typed = (value: string) =>
      rules.judge({ ...READ, bankAccountNo: { how: "TYPED", value } }, PRINTED);
    expect(typed("0000-0000-0001")).toMatchObject({
      ok: true,
      raw: { bankAccountNo: "0000-0000-0001" },
      notes: { bankAccountNo: "TYPED" },
    });
    expect(typed("0000 0000 0002")).toMatchObject({
      ok: true,
      notes: { bankAccountNo: "TYPED_OVER" },
    });
  });

  it("notes a typed one as typed when the page prints none", () => {
    expect(
      rules.judge(
        { ...READ, iban: { how: "TYPED", value: "ZZ00DEMO00000000000001" } },
        PRINTED,
      ),
    ).toMatchObject({ ok: true, notes: { iban: "TYPED" } });
  });

  it("refuses none for a detail the page prints", () => {
    expect(
      rules.judge({ ...READ, swiftCode: { how: "NONE" } }, PRINTED),
    ).toEqual({
      ok: false,
      problems: [{ key: "swiftCode", code: "detail_printed" }],
    });
  });

  it("refuses as printed for a detail that was not read, and none for one printed twice", () => {
    const twice = boxOf(
      [[8, `Account no: ${ACCOUNT}`]],
      [[8, "Account number: 0000 0000 0002"]],
    );
    const given: GivenDetails = {
      bankAccountNo: { how: "READ" },
      swiftCode: { how: "READ" },
      iban: { how: "NONE" },
    };
    expect(rules.judge(given, twice)).toEqual({
      ok: false,
      problems: [
        { key: "bankAccountNo", code: "detail_not_read" },
        { key: "swiftCode", code: "detail_not_read" },
      ],
    });
    expect(
      rules.judge({ ...given, bankAccountNo: { how: "NONE" } }, twice),
    ).toMatchObject({
      ok: false,
      problems: [{ key: "bankAccountNo", code: "detail_printed" }, {}],
    });
  });

  it("lets a person say that there is none when it is not clear, and notes that", () => {
    const unclear = boxOf(
      [[8, "Account no: 12 345"]],
      [[8, "SWIFT: DEMOZZ00XXX"]],
    );
    expect(unclear.details[0]?.found).toBe("unclear");
    expect(
      rules.judge({ ...READ, bankAccountNo: { how: "NONE" } }, unclear),
    ).toEqual({
      ok: true,
      raw: { swiftCode: "DEMOZZ00XXX" },
      notes: { bankAccountNo: "NONE_OVER", swiftCode: "READ", iban: "NONE" },
    });
    expect(
      rules.judge(
        { ...READ, bankAccountNo: { how: "TYPED", value: ACCOUNT } },
        unclear,
      ),
    ).toMatchObject({ ok: true, notes: { bankAccountNo: "TYPED" } });
    expect(rules.judge(READ, unclear)).toEqual({
      ok: false,
      problems: [{ key: "bankAccountNo", code: "detail_not_read" }],
    });
  });

  it("answers every problem at once, and repeats no value", () => {
    const outcome = rules.judge(
      {
        bankAccountNo: { how: "TYPED", value: "not-a-number" },
        swiftCode: { how: "TYPED", value: "  " },
        iban: { how: "TYPED", value: "ZZ00" },
      },
      PRINTED,
    );
    expect(outcome).toEqual({
      ok: false,
      problems: [
        { key: "bankAccountNo", code: "bad_format" },
        { key: "swiftCode", code: "blank" },
        { key: "iban", code: "bad_format" },
      ],
    });
    expect(JSON.stringify(outcome)).not.toContain("not-a-number");
  });
});
