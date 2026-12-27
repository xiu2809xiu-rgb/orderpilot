import { HttpResponse, http } from "msw";
import type { BankDetailKey } from "@orderpilot/shared";
import { server } from "@/test/server";
import type { DocumentPayeeDecideBody } from "@/lib/api/generated/model";
import type { Payee, PayeeDetail } from "./payeeState";
import { SUPPORT_ID } from "./reviewHarness";
import { STORED_ID as ID } from "./uploadHarness";

/**
 * A stand-in for the payee's routes: it keeps one document's answer and its
 * version, and answers the question and a decision the way the API does, by its
 * own small copy of the rules (a stale version is a 409, a vendor is found by
 * its number only). Every vendor and number in it is made up for the test.
 */

/** A bank detail as Support gets it: that there is one, never what it is. */
const hidden = (key: BankDetailKey): PayeeDetail["value"] => ({
  field: `bankHold.${key}`,
  classification: "restricted",
  masked: true,
  value: null,
  reason: "bankDetails",
});

export function payeeDetail(
  key: BankDetailKey,
  over: Partial<PayeeDetail> = {},
): PayeeDetail {
  return {
    key,
    found: "read",
    page: 1,
    box: [0.1, 0.7, 0.3, 0.02],
    segmentIds: [`${key}-1`],
    given: null,
    value: hidden(key),
    ...over,
  };
}

/** Something on the page may be this detail, and the rules cannot tell. */
export const unclear = (key: BankDetailKey): PayeeDetail =>
  payeeDetail(key, { found: "unclear", value: null });

/** A detail the page does not print. */
export const notPrinted = (key: BankDetailKey): PayeeDetail =>
  payeeDetail(key, {
    found: "none",
    page: null,
    box: null,
    segmentIds: [],
    value: null,
  });

/** A vendor's paper nobody has answered for: an account and a SWIFT code are printed, and no IBAN. */
export function payeeView(over: Partial<Payee> = {}): Payee {
  return {
    documentId: ID,
    documentVersion: 1,
    suggested: "VENDOR",
    printedName: "Norvale Distribution",
    details: [
      payeeDetail("bankAccountNo"),
      payeeDetail("swiftCode", { page: 2 }),
      notPrinted("iban"),
    ],
    decision: null,
    left: true,
    check: null,
    openHolds: 0,
    ...over,
  };
}

/** Our own paper, whose text says so: nobody is asked anything. */
export const ownPaper = (over: Partial<Payee> = {}): Payee =>
  payeeView({
    suggested: "OWN",
    printedName: "Spectra Innovations",
    left: false,
    ...over,
  });

const DECIDED = {
  decidedAt: "2026-12-27T04:00:00.000Z",
  decidedById: SUPPORT_ID,
};
export const decidedOwn = { issuer: "OWN" as const, ...DECIDED };

/** A vendor's paper a person has answered for, as printed. */
export function decidedVendor(over: Partial<Payee> = {}): Payee {
  const view = payeeView();
  return {
    ...view,
    left: false,
    decision: {
      issuer: "VENDOR",
      vendorNo: "V-0001",
      vendorName: "Norvale Distribution",
      ...DECIDED,
    },
    details: view.details.map((detail) => ({
      ...detail,
      given: detail.found === "none" ? "NONE" : "READ",
    })),
    check: { outcome: "match", differingFields: [] },
    ...over,
  };
}

export const VENDORS = [
  { no: "V-0001", name: "Norvale Distribution" },
  { no: "V-0002", name: "Norvale Distributors" },
  { no: "V-0003", name: "Kestrel Bay Supply" },
] as const;

/** GET /master-data/vendors, by number or name, as the lookup asks it. */
export function serveVendors() {
  server.use(
    http.get("*/api/v1/master-data/vendors", ({ request }) => {
      const url = new URL(request.url);
      const text = (url.searchParams.get("search") ?? "").toLowerCase();
      const found = VENDORS.filter(({ no, name }) =>
        `${no} ${name}`.toLowerCase().includes(text),
      );
      return HttpResponse.json({
        data: found.map(({ no, name }) => ({
          no,
          name,
          currencyCode: "USD",
          paymentTermsCode: "NET30",
          openPurchaseOrders: 0,
          overduePurchaseOrders: 0,
          itemsSupplied: 1,
          balanceLcy: {
            field: "vendor.balanceLcy",
            classification: "CONFIDENTIAL",
            masked: true,
            value: null,
            reason: "price",
          },
        })),
        meta: { page: 1, pageSize: 200, total: found.length },
      });
    }),
  );
}

interface Refused {
  status: number;
  code: "VALIDATION_FAILED" | "CONFLICT" | "NOT_FOUND" | "INTERNAL_ERROR";
  details?: { path: string; message: string }[];
}

export interface PayeeStand {
  payee: Payee;
  /** How often the question was asked. */
  asked: number;
  /** The bodies of the decisions it was sent, in order. */
  bodies: DocumentPayeeDecideBody[];
  /** The next decision is refused with this, once. */
  fail: Refused | null;
  /** The next questions are refused with this status until it is null. */
  failAsk: number | null;
  /** The next decisions are answered once this is over. */
  wait: Promise<void> | null;
  /** What the comparison finds for a vendor's details. */
  check: NonNullable<Payee["check"]>;
  /** The document's version: its own, or the one another stand-in keeps for the same document. */
  version: { get: () => number; set: (version: number) => void };
}

function refuse({ status, code, details = [] }: Refused) {
  return HttpResponse.json(
    {
      error: {
        code,
        message: "server words",
        details,
        traceId: "trace-payee-1",
      },
    },
    { status },
  );
}

export function servePayee(payee: Payee = payeeView()): PayeeStand {
  const stand: PayeeStand = {
    payee,
    asked: 0,
    bodies: [],
    fail: null,
    failAsk: null,
    wait: null,
    check: { outcome: "match", differingFields: [] },
    version: {
      get: () => stand.payee.documentVersion,
      set: (documentVersion) => {
        stand.payee = { ...stand.payee, documentVersion };
      },
    },
  };
  const view = () =>
    HttpResponse.json({
      data: { ...stand.payee, documentVersion: stand.version.get() },
    });
  const decided = (payee: Payee) => {
    stand.payee = payee;
    stand.version.set(stand.version.get() + 1);
    return view();
  };
  server.use(
    http.get("*/api/v1/documents/:id/payee", () => {
      stand.asked += 1;
      return stand.failAsk === null
        ? view()
        : refuse({ status: stand.failAsk, code: "INTERNAL_ERROR" });
    }),
    http.put("*/api/v1/documents/:id/payee", async ({ request }) => {
      const body = (await request.json()) as DocumentPayeeDecideBody;
      stand.bodies.push(body);
      await stand.wait;
      const { fail } = stand;
      stand.fail = null;
      if (fail) return refuse(fail);
      if (body.documentVersion !== stand.version.get()) {
        return refuse({
          status: 409,
          code: "CONFLICT",
          details: [{ path: "documentVersion", message: "stale" }],
        });
      }
      if (body.issuer === "OWN") {
        return decided({
          ...stand.payee,
          left: false,
          check: null,
          decision: { ...decidedOwn, vendorNo: null, vendorName: null },
        });
      }
      const vendor = VENDORS.find(({ no }) => no === body.vendorNo);
      if (!vendor) {
        return refuse({
          status: 400,
          code: "VALIDATION_FAILED",
          details: [{ path: "vendorNo", message: "vendor_not_found" }],
        });
      }
      return decided({
        ...stand.payee,
        left: false,
        check: stand.check,
        decision: {
          issuer: "VENDOR",
          vendorNo: vendor.no,
          vendorName: vendor.name,
          ...DECIDED,
        },
        details: stand.payee.details.map((detail) => {
          const given = body.details[detail.key].how;
          return {
            ...detail,
            given,
            value: given === "NONE" ? null : hidden(detail.key),
          };
        }),
      });
    }),
  );
  return stand;
}
