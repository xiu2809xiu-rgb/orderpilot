import { BANK_DETAIL_KEYS } from "@orderpilot/shared";
import { beforeAll, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { ApiError } from "@/lib/api/errors";
import type { Translate } from "@/lib/translate";
import { must } from "@/test/must";
import type { Payee } from "./payeeState";
import {
  payeeBodyOf,
  payeeFormSchema,
  payeeFormStart,
  wordedRefusal,
  type PayeeFormSent,
  type PayeeFormValues,
} from "./payeeForm";
import {
  decidedVendor,
  notPrinted,
  payeeDetail,
  payeeView,
  unclear,
} from "./payeeHarness";

let t: Translate;
beforeAll(async () => {
  await i18n.loadNamespaces(["directions-intake"]);
  t = i18n.getFixedT("en", "directions-intake");
});

const VENDOR = { number: "V-0001", name: "Norvale Distribution" };

/** Everything as printed, and no IBAN, for the vendor above. */
const filled = (over: Partial<PayeeFormValues["details"]> = {}) =>
  ({
    vendor: VENDOR,
    details: {
      bankAccountNo: { how: "READ", value: "" },
      swiftCode: { how: "READ", value: "" },
      iban: { how: "NONE", value: "" },
      ...over,
    },
  }) satisfies PayeeFormSent;

describe("where the form starts", () => {
  it("takes what the page prints, leaves out what it does not, and picks no vendor", () => {
    expect(payeeFormStart(payeeView())).toEqual({ ...filled(), vendor: null });
  });

  it("starts with typing where nobody could take the page's own value", () => {
    const start = payeeFormStart(
      payeeView({
        details: [
          payeeDetail("bankAccountNo", { found: "several" }),
          payeeDetail("swiftCode", { found: "picture" }),
          notPrinted("iban"),
        ],
      }),
    );
    expect(start.details.bankAccountNo).toEqual({ how: "TYPED", value: "" });
    expect(start.details.swiftCode).toEqual({ how: "TYPED", value: "" });
    expect(start.details.iban).toEqual({ how: "NONE", value: "" });
  });

  const waysOf = (details: Payee["details"]) => {
    const start = payeeFormStart(payeeView({ details })).details;
    return BANK_DETAIL_KEYS.map((key) => start[key].how);
  };
  const [account, code, iban] = BANK_DETAIL_KEYS;

  it("starts with typing where something on the page may be the value", () => {
    expect(
      waysOf([payeeDetail(account), unclear(code), unclear(iban)]),
    ).toEqual(["READ", "TYPED", "TYPED"]);
  });

  it.each([
    ["nothing", [notPrinted(account), notPrinted(code), notPrinted(iban)]],
    ["a code", [notPrinted(account), payeeDetail(code), notPrinted(iban)]],
    [
      "only what may be one",
      [notPrinted(account), payeeDetail(code), unclear(iban)],
    ],
  ])(
    "leaves it to a person to say that there is no account, on a page with %s",
    (_what, details) => {
      expect(waysOf(details)[0]).toBe("TYPED");
    },
  );

  it("asks nothing more where the page prints an IBAN and no account number", () => {
    for (const found of ["read", "several", "picture"] as const) {
      expect(
        waysOf([
          notPrinted(account),
          payeeDetail(code),
          payeeDetail(iban, { found }),
        ])[0],
      ).toBe("NONE");
    }
  });

  it("starts from the answer that there is none, once a person gave it", () => {
    const none = { given: "NONE" as const };
    expect(
      waysOf([
        { ...notPrinted(account), ...none },
        { ...unclear(code), ...none },
        { ...unclear(iban), ...none },
      ]),
    ).toEqual(["NONE", "NONE", "NONE"]);
    // The page prints one now, so that answer no longer stands.
    expect(
      waysOf([
        payeeDetail(account, none),
        notPrinted(code),
        notPrinted(iban),
      ])[0],
    ).toBe("READ");
  });

  it("starts from the answer that stands, and asks for a typed number again, because it never comes back", () => {
    const decided = decidedVendor();
    const [first, ...others] = decided.details;
    const start = payeeFormStart({
      ...decided,
      details: [{ ...must(first), given: "TYPED" }, ...others],
    });
    expect(start.vendor).toEqual(VENDOR);
    expect(start.details.bankAccountNo).toEqual({ how: "TYPED", value: "" });
    expect(start.details.swiftCode).toEqual({ how: "READ", value: "" });
    // One that was typed though the page prints none.
    expect(
      waysOf([
        payeeDetail(account),
        payeeDetail(code),
        { ...notPrinted(iban), given: "TYPED" as const },
      ])[2],
    ).toBe("TYPED");
  });
});

describe("what the form checks before it sends", () => {
  const problems = (values: unknown) => {
    const result = payeeFormSchema(t).safeParse(values);
    return result.success
      ? []
      : result.error.issues.map(
          ({ path, message }) => `${path.join(".")}: ${message}`,
        );
  };

  it("takes a vendor with everything as printed", () => {
    expect(problems(filled())).toEqual([]);
  });

  it("asks for the vendor", () => {
    expect(problems({ ...filled(), vendor: null })).toEqual([
      "vendor: Choose the vendor from the list.",
    ]);
  });

  it("asks for a typed detail that is blank, by its own name", () => {
    const blank = { how: "TYPED" as const, value: "  " };
    expect(
      problems(filled({ bankAccountNo: blank, swiftCode: blank, iban: blank })),
    ).toEqual([
      "details.bankAccountNo.value: Type the account number.",
      "details.swiftCode.value: Type the SWIFT code.",
      "details.iban.value: Type the IBAN.",
    ]);
  });

  it("says what each kind of detail looks like, and never repeats what was typed", () => {
    const typed = { how: "TYPED" as const, value: "zz-9" };
    const said = problems(
      filled({ bankAccountNo: typed, swiftCode: typed, iban: typed }),
    );
    expect(said).toEqual([
      "details.bankAccountNo.value: An account number has 4 to 34 letters and digits, and at least 4 digits.",
      "details.swiftCode.value: A SWIFT code has 8 or 11 characters: 6 letters, then letters or digits.",
      "details.iban.value: An IBAN starts with 2 letters and 2 digits, and has 12 to 34 characters.",
    ]);
    expect(said.join(" ")).not.toContain("zz-9");
  });

  it("judges nothing that is not typed", () => {
    expect(
      problems(filled({ bankAccountNo: { how: "READ", value: "zz-9" } })),
    ).toEqual([]);
  });
});

describe("what a save sends", () => {
  it("sends the vendor's number and no name, and a value only where one was typed", () => {
    const body = payeeBodyOf(
      filled({ bankAccountNo: { how: "TYPED", value: "000-111 222" } }),
      7,
    );
    expect(body).toEqual({
      issuer: "VENDOR",
      documentVersion: 7,
      vendorNo: "V-0001",
      details: {
        bankAccountNo: { how: "TYPED", value: "000-111 222" },
        swiftCode: { how: "READ" },
        iban: { how: "NONE" },
      },
    });
  });

  it("drops a number left behind in a field that is taken as printed", () => {
    const body = payeeBodyOf(
      filled({ bankAccountNo: { how: "READ", value: "000-111-222" } }),
      1,
    );
    expect(JSON.stringify(body)).not.toContain("000-111-222");
  });
});

describe("a refused save, in words", () => {
  const refused = (
    status: number,
    ...details: { path: string; message: string }[]
  ) =>
    new ApiError(
      status === 409 ? "CONFLICT" : "VALIDATION_FAILED",
      "server words",
      status,
      "trace-1",
      details,
    );
  const worded = (error: unknown) => wordedRefusal(error, t) as ApiError;

  it("puts a refusal at the field it is about", () => {
    const error = worded(
      refused(400, { path: "vendorNo", message: "vendor_not_found" }),
    );
    expect(error.details).toEqual([
      {
        path: "vendorNo",
        message:
          "Business Central has no vendor with this number. Choose one from the list.",
      },
    ]);
    expect(error.traceId).toBe("trace-1");
  });

  it.each(BANK_DETAIL_KEYS)("words a refused %s as the form would", (key) => {
    const details = worded(
      refused(
        400,
        { path: `details.${key}`, message: "bad_format" },
        { path: `details.${key}`, message: "detail_printed" },
      ),
    ).details;
    expect(details.map(({ message }) => message)).toEqual([
      i18n.t(`payee.problems.bad_format.${key}`, { ns: "directions-intake" }),
      "The page prints one. Take it as printed, or type it.",
    ]);
  });

  it("says a changed document for the whole form, at no field", () => {
    const error = worded(
      refused(409, { path: "documentVersion", message: "stale" }),
    );
    expect(error.message).toBe(
      "This document was changed elsewhere. Here is its current state.",
    );
    expect(error.details).toEqual([]);
  });

  it("says that a deleted upload was removed", () => {
    expect(
      worded(new ApiError("NOT_FOUND", "server words", 404, "t-8")).message,
    ).toBe("This upload was removed.");
  });

  it("leaves a fault with no code as it is, for the app's own words", () => {
    const fault = new ApiError("INTERNAL_ERROR", "server words", 500, "t-9");
    expect(wordedRefusal(fault, t)).toBe(fault);
    const offline = new TypeError("Failed to fetch");
    expect(wordedRefusal(offline, t)).toBe(offline);
  });

  it("never shows a code it has no words for", () => {
    const error = worded(
      refused(
        400,
        { path: "vendorNo", message: "vendor_not_found" },
        { path: "details.iban", message: "something_new" },
      ),
    );
    expect(error.details.map(({ path }) => path)).toEqual(["vendorNo"]);
  });
});
