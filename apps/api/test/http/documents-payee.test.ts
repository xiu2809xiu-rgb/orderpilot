import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  documentConfirmationResponseSchema,
  documentConfirmedDataSchema,
  documentFieldReviewPath,
  documentPath,
  documentPayeePath,
  documentPayeeResponseSchema,
  documentTypeDecisionResponseSchema,
  documentTypePath,
  errorEnvelopeSchema,
  type ClassifiedDocumentType,
  type DocumentPayee,
  type GivenBankDetail,
} from "@orderpilot/shared";
import { syntheticDataset } from "@orderpilot/synthetic-data";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { DocumentReviewAuditor } from "../../src/modules/documents/document-review-auditor.js";
import { AuthorisationService } from "../../src/modules/governance/authorisation.service.js";
import {
  MASTER_DATA_READER,
  type MasterDataReader,
} from "../../src/modules/master-data/domain/master-data-reader.js";
import {
  API,
  adminByPassword,
  auditEvents,
  call,
  demoSignIn,
  type Browser,
} from "../support/auth.js";
import { expectFilingFresh } from "../support/document-filing-drift.js";
import { documentsHarness } from "../support/documents-review-harness.js";
import { postDocument, prismaOf } from "../support/documents.js";
import { DEMO_DIRECTORY } from "../support/oracle-answer.js";
import { resetTestData } from "../support/reset.js";
import { makeCsv } from "../support/synthetic-files.js";
import { createTestApp, type TestApp } from "../support/test-app.js";

// Who a proforma invoice asks to be paid, and a vendor's bank details on their
// way to area 4's hold (#633, ADR 0113). Every paper is written here, for the
// vendors and the made-up accounts of the synthetic set. ZZ is not a country.

const SPECTRA = "Spectra Demo Pte Ltd";
const CHANGED = {
  bankAccountNo: "000000007702",
  swiftCode: "DEMOZZ77",
  iban: "ZZ00DEMO0000000007702",
};
const READ = { how: "READ" } as const;
const NONE = { how: "NONE" } as const;
const typed = (value: string) => ({ how: "TYPED", value }) as const;

interface Paper {
  /** Who it is made out to, or null for a paper that does not say. */
  readonly billTo?: string | null;
  /** More rows of the head, each a label and what stands beside it. */
  readonly head?: readonly (readonly [string, string])[];
  readonly payee?: string | null;
  readonly bankAccountNo?: string | null;
  readonly swiftCode?: string | null;
  readonly iban?: string | null;
}

describe("who a proforma invoice asks to be paid (#633)", () => {
  let t: TestApp;
  let finance: Browser;
  const h = documentsHarness(() => t);
  const dataset = syntheticDataset();

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp({
      DOCUMENT_READ_ENABLED: "true",
      DOCUMENT_UPLOADS_PER_HOUR: "500",
      DOCUMENT_UPLOADS_PER_DAY: "5000",
      BANK_FINGERPRINT_KEY: "made-up-fingerprint-key-for-this-test-0001",
    });
    finance = await demoSignIn(t, "FINANCE");
    // Nobody may pay a vendor until area 4 says who (ADR 0050), so the test lets Finance.
    const granted = await call(
      t,
      await adminByPassword(t),
      "put",
      `${API}/governance/matrix/FINANCE/permissions/payments.post`,
      { csrf: true, body: { granted: true } },
    );
    expect(granted.status, JSON.stringify(granted.body)).toBe(200);
  }, 60_000);
  afterAll(async () => {
    await t.close();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  // ---- papers and people --------------------------------------------------------------

  /** One vendor of the synthetic set, with the account its record holds. */
  function vendorAt(index: number) {
    const vendor = dataset.vendors[index];
    const account = dataset.vendorBankAccounts.find(
      ({ vendorNo }) => vendorNo === vendor?.no,
    );
    if (vendor === undefined || account === undefined) {
      throw new Error("the synthetic set has no vendor left");
    }
    return { vendor, account };
  }
  /** The vendor of every test that leaves no hold behind and does not ask what is stored. */
  const anyVendor = () => vendorAt(0);
  let met = 0;
  /** A vendor no other test here has met. */
  const newVendor = () => vendorAt(++met);

  let papers = 0;
  function sheetOf({ billTo = SPECTRA, head = [], ...paper }: Paper) {
    papers += 1;
    const number = `PI-TEST-${String(papers).padStart(3, "0")}`;
    const row = (label: string, value: string | null | undefined) =>
      value === null || value === undefined ? [] : [[label, value]];
    const file = makeCsv([
      ["PROFORMA INVOICE"],
      ["PI No", number],
      ["PO No", "SPO-0001"],
      ...row("Bill to", billTo),
      ...head.map((cells) => [...cells]),
      ["Currency", "USD"],
      ["Part Number", "Description", "Quantity", "Unit Price", "Amount"],
      ["SYN-KB-1", "Synthetic keyboard", "10", "5.00", "50.00"],
      ["Total", "", "", "", "50.00"],
      ...row("Beneficiary", paper.payee),
      ...row("Account No", paper.bankAccountNo),
      ...row("SWIFT", paper.swiftCode),
      ...row("IBAN", paper.iban),
      ["Synthetic demo data"],
    ]);
    return { file, number };
  }

  const viewOf = async (b: Browser, id: string): Promise<DocumentPayee> => {
    const res = await call(t, b, "get", documentPayeePath(id));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return documentPayeeResponseSchema.parse(res.body).data;
  };
  const put = (b: Browser | null, id: string, body: object) =>
    call(t, b, "put", documentPayeePath(id), { csrf: true, body });
  const putType = async (
    b: Browser,
    id: string,
    type: ClassifiedDocumentType | null,
    documentVersion: number,
  ) => {
    const res = await call(t, b, "put", documentTypePath(id), {
      csrf: true,
      body:
        type === null
          ? { action: "confirm", documentVersion }
          : { action: "change", type, documentVersion },
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return documentTypeDecisionResponseSchema.parse(res.body).data;
  };

  /** A new visitor's file, read, with its type decided and every field that needs a person. */
  async function readFile(
    file: Buffer,
    kind: { readonly contentType: string; readonly fileName: string },
    { decideFields = true } = {},
  ) {
    const browser = await demoSignIn(t, "SUPPORT");
    const sent = await postDocument(t, browser, file, {
      attested: true,
      ...kind,
    });
    expect(sent.status, JSON.stringify(sent.body)).toBe(202);
    const { id } = (sent.body as { data: { id: string } }).data;
    const read = await h.waitFor(browser, id, ["NEEDS_REVIEW"]);
    expect(read.classification?.type).toBe("PROFORMA_INVOICE");
    await putType(browser, id, null, read.documentVersion);
    await vi.waitFor(
      async () => {
        const now = await h.waitFor(browser, id, ["NEEDS_REVIEW"]);
        expect(now.fieldsReadAs).toBe("PROFORMA_INVOICE");
      },
      { timeout: 25_000, interval: 150 },
    );
    if (decideFields) await h.decideWhatNeedsAPerson(browser, id);
    return { browser, id };
  }

  /** The same for a sheet that is written here. */
  async function arrived(
    paper: Paper,
    options: { decideFields?: boolean } = {},
  ) {
    const { file, number } = sheetOf(paper);
    const kind = { contentType: "text/csv", fileName: "a-made-up-paper.csv" };
    return { ...(await readFile(file, kind, options)), number };
  }

  /** Corrects the customer's name on the document, as a person does on its fields. */
  async function correctCustomer(b: Browser, id: string, value: string) {
    const customer = (await h.fieldsOf(b, id)).fields.find(
      ({ key }) => key === "customerName",
    );
    const res = await call(
      t,
      b,
      "put",
      documentFieldReviewPath(id, customer?.id ?? ""),
      {
        csrf: true,
        body: {
          action: "correct",
          fieldVersion: customer?.review.fieldVersion,
          value,
        },
      },
    );
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  }

  /** A vendor's paper with the account of its record, or with another one printed. */
  async function fromVendor(
    over: Paper = {},
    { vendor, account } = anyVendor(),
  ) {
    const paper = await arrived({
      payee: vendor.name,
      bankAccountNo: account.bankAccountNo,
      swiftCode: account.swiftCode,
      iban: account.iban,
      ...over,
    });
    return { ...paper, vendor, account };
  }

  const decision = (
    documentVersion: number,
    vendorNo: string,
    details: Partial<Record<keyof typeof CHANGED, GivenBankDetail>> = {},
  ) => ({
    issuer: "VENDOR",
    documentVersion,
    vendorNo,
    details: { bankAccountNo: READ, swiftCode: READ, iban: READ, ...details },
  });

  /** Decides a vendor's paper as printed, unless told otherwise. */
  async function decide(
    b: Browser,
    id: string,
    vendorNo: string,
    details: Parameters<typeof decision>[2] = {},
  ): Promise<DocumentPayee> {
    const { documentVersion } = await viewOf(b, id);
    const res = await put(b, id, decision(documentVersion, vendorNo, details));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return documentPayeeResponseSchema.parse(res.body).data;
  }

  async function confirm(b: Browser, id: string): Promise<number> {
    const { documentVersion } = await h.fieldsOf(b, id);
    const res = await h.postConfirm(b, id, documentVersion);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return documentConfirmationResponseSchema.parse(res.body).data
      .documentVersion;
  }

  const problemsOf = (res: { body: unknown }) =>
    errorEnvelopeSchema.parse(res.body).error.details ?? [];
  const holdsOf = (vendorNo: string) =>
    prismaOf(t).vendorBankHold.findMany({ where: { vendorNo } });
  const rowsOf = async (id: string, action: string) =>
    (await auditEvents(t)).filter(
      (event) => event.action === action && event.entityId === id,
    );
  const eventsOf = async (id: string) =>
    (
      await prismaOf(t).outboxEvent.findMany({
        where: { subjectId: id, name: "document.confirmed" },
        orderBy: { sequence: "asc" },
      })
    ).map((row) => documentConfirmedDataSchema.parse(row.data));
  /** Whether area 4 would let Finance pay this vendor now, and by which rule not. */
  const paying = (vendorNo: string) =>
    t.app.get(AuthorisationService).decide({
      actor: { userId: finance.session.user.id, role: "FINANCE" },
      action: "vendor-payment.release",
      resource: { type: "VendorPayment", id: "PAY-1" },
      vendorNo,
    });

  // ---- whose paper it is ----------------------------------------------------------------

  it("asks nobody about a paper that asks for Spectra to be paid", async () => {
    const { browser, id } = await arrived({
      billTo: "Demo Customer Pvt Ltd",
      // The customer collects the goods at our door, which does not make it our bill.
      head: [["Ship to", SPECTRA]],
      payee: SPECTRA,
      bankAccountNo: "000000009901",
      swiftCode: "DEMOZZ00",
    });
    expect(await viewOf(browser, id)).toMatchObject({
      suggested: "OWN",
      printedName: SPECTRA,
      decision: null,
      left: false,
      check: null,
      openHolds: 0,
    });
    await confirm(browser, id);
    const [row] = await rowsOf(id, "document.confirmed");
    expect(row?.changes).toMatchObject({ vendorNo: "none", bankCheck: "none" });
    expect((await eventsOf(id)).map((event) => event.vendorNo)).toEqual([null]);
    expect(await rowsOf(id, "document.payee-decided")).toEqual([]);
  });

  it("keeps Confirm waiting for a vendor's paper, and writes nothing meanwhile", async () => {
    const { browser, id, vendor } = await fromVendor();
    const before = await viewOf(browser, id);
    expect(before).toMatchObject({
      suggested: "VENDOR",
      printedName: vendor.name,
      decision: null,
      left: true,
    });
    // The page says where each detail is printed, and that it is hidden from this person.
    for (const detail of before.details) {
      expect(detail, detail.key).toMatchObject({
        found: "read",
        given: null,
        value: { masked: true, value: null, reason: "bankDetails" },
      });
      expect(detail.segmentIds, detail.key).not.toEqual([]);
    }
    const fields = await h.fieldsOf(browser, id);
    const res = await h.postConfirm(browser, id, fields.documentVersion);
    expect(res.status).toBe(409);
    expect(problemsOf(res)).toEqual([
      { path: "document", message: "payee_left" },
    ]);
    // Not one field was confirmed as read on the way to the refusal.
    expect(await h.fieldsOf(browser, id)).toEqual(fields);
    expect(await eventsOf(id)).toEqual([]);
  });

  it("shows the payee's name without the number that is printed behind it", async () => {
    const { vendor, account } = anyVendor();
    const { browser, id } = await arrived({
      payee: `${vendor.name} A/C ${account.bankAccountNo}`,
    });
    const view = await viewOf(browser, id);
    expect(view).toMatchObject({
      suggested: "VENDOR",
      printedName: vendor.name,
    });
    expect(JSON.stringify(view)).not.toContain(account.bankAccountNo);
    // It counts as printed all the same, so a person can say so.
    expect(view.details.find(({ key }) => key === "bankAccountNo")?.found).toBe(
      "read",
    );
  });

  it("asks about a paper that names nobody, and takes our own for an answer", async () => {
    const { browser, id } = await arrived({ billTo: null });
    const before = await viewOf(browser, id);
    expect(before).toMatchObject({ suggested: null, left: true });
    const ours = { issuer: "OWN", documentVersion: before.documentVersion };
    const res = await put(browser, id, ours);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    // The same press again is answered as it stands, and written once.
    expect((await put(browser, id, ours)).body).toEqual(res.body);
    expect(documentPayeeResponseSchema.parse(res.body).data).toMatchObject({
      documentVersion: before.documentVersion + 1,
      left: false,
      check: null,
      decision: {
        issuer: "OWN",
        vendorNo: null,
        vendorName: null,
        decidedById: browser.session.user.id,
      },
    });
    await confirm(browser, id);
    const rows = await rowsOf(id, "document.payee-decided");
    expect(rows.map((row) => row.changes)).toEqual([
      {
        documentId: id,
        issuer: "OWN",
        suggested: "none",
        vendorNo: "none",
        accountNoHow: "none",
        swiftHow: "none",
        ibanHow: "none",
        bankCheck: "none",
        documentVersion: before.documentVersion + 1,
        demoSession: true,
      },
    ]);
  });

  it("knows from the page alone that a paper is made out to Spectra", async () => {
    const { vendor } = anyVendor();
    const { browser, id } = await arrived({
      billTo: null,
      head: [["Messrs", SPECTRA]],
      payee: vendor.name,
    });
    // No field says so: the reader of the fields does not know this word.
    const { fields } = await h.fieldsOf(browser, id);
    expect(JSON.stringify(fields)).not.toContain(SPECTRA);
    expect(await viewOf(browser, id)).toMatchObject({
      suggested: "VENDOR",
      left: true,
    });
  });

  it("knows it from the customer's name that was read, until a person corrects that", async () => {
    const { vendor } = anyVendor();
    const { browser, id } = await arrived(
      { billTo: null, payee: vendor.name },
      { decideFields: false },
    );
    expect((await viewOf(browser, id)).suggested).toBeNull();
    // This page names Spectra nowhere, so no reader finds the name. It is put here by hand, as if from a picture.
    const read = await prismaOf(t).documentField.updateMany({
      where: { key: "customerName", extraction: { documentId: id } },
      data: { value: SPECTRA },
    });
    expect(read.count).toBe(1);
    expect((await viewOf(browser, id)).suggested).toBe("VENDOR");
    await correctCustomer(browser, id, "Demo Customer Pvt Ltd");
    expect((await viewOf(browser, id)).suggested).toBeNull();
  });

  // Decided and never confirmed, so neither leaves a hold behind.
  it.each([
    ["vendor-pi-po-0061", "match", []],
    ["vendor-pi-po-0061-other-account", "differs", ["bankAccountNo", "iban"]],
  ] as const)(
    "reads the demo paper %s: a vendor's, for Spectra without a note, and the comparison says %s",
    async (name, outcome, differingFields) => {
      const { browser, id } = await readFile(
        readFileSync(resolve(DEMO_DIRECTORY, `${name}.pdf`)),
        { contentType: "application/pdf", fileName: `${name}.pdf` },
        { decideFields: false },
      );
      const customer = (await h.fieldsOf(browser, id)).fields.find(
        ({ key }) => key === "customerName",
      );
      expect(customer?.value).toBe(SPECTRA);
      expect(customer?.reasons).not.toContain("customer_is_supplier");
      expect(await viewOf(browser, id)).toMatchObject({
        suggested: "VENDOR",
        printedName: "Quenby Origin Works",
        left: true,
      });
      const { check, openHolds } = await decide(browser, id, "V-0003");
      expect({ check, openHolds }).toEqual({
        check: { outcome, differingFields },
        openHolds: 0,
      });
    },
  );

  it("refuses our own for a paper made out to Spectra that asks for somebody else, and audits every try", async () => {
    const { browser, id } = await fromVendor();
    const { documentVersion } = await viewOf(browser, id);
    for (let press = 0; press < 2; press += 1) {
      const res = await put(browser, id, { issuer: "OWN", documentVersion });
      expect(res.status).toBe(400);
      expect(problemsOf(res)).toEqual([
        { path: "issuer", message: "made_out_to_us" },
      ]);
    }
    expect((await viewOf(browser, id)).left).toBe(true);
    const refused = (await rowsOf(id, "document.review-refused")).filter(
      (row) => JSON.stringify(row.changes).includes("made_out_to_us"),
    );
    expect(refused).toHaveLength(2);
  });

  it("asks again when the customer is corrected to Spectra after somebody said our own", async () => {
    const { vendor, account } = anyVendor();
    const { browser, id } = await arrived({
      billTo: null,
      payee: vendor.name,
      bankAccountNo: account.bankAccountNo,
    });
    const { documentVersion } = await viewOf(browser, id);
    const said = await put(browser, id, { issuer: "OWN", documentVersion });
    expect(said.status, JSON.stringify(said.body)).toBe(200);
    await correctCustomer(browser, id, SPECTRA);
    expect(await viewOf(browser, id)).toMatchObject({
      suggested: "VENDOR",
      decision: { issuer: "OWN" },
      left: true,
    });
    const now = await h.fieldsOf(browser, id);
    const res = await h.postConfirm(browser, id, now.documentVersion);
    expect(problemsOf(res)).toEqual([
      { path: "document", message: "payee_left" },
    ]);
  });

  // ---- a vendor's details -----------------------------------------------------------------

  it("finds a vendor's printed details the same as the stored ones, and holds nothing", async () => {
    const { browser, id, vendor } = await fromVendor();
    const before = await viewOf(browser, id);
    const after = await decide(browser, id, vendor.no);
    expect(after).toMatchObject({
      documentVersion: before.documentVersion + 1,
      left: false,
      check: { outcome: "match", differingFields: [] },
      openHolds: 0,
      decision: {
        issuer: "VENDOR",
        vendorNo: vendor.no,
        vendorName: vendor.name,
        decidedById: browser.session.user.id,
      },
    });
    for (const detail of after.details) {
      expect(detail, detail.key).toMatchObject({
        found: "read",
        given: "READ",
      });
      expect(detail.page).toBe(1);
      expect(detail.box).not.toBeNull();
      // Support never sees a bank detail, not even its last four.
      expect(detail.value).toMatchObject({
        masked: true,
        value: null,
        reason: "bankDetails",
      });
    }
    // The cabinet files it under the vendor from the decision on, not only once it is confirmed.
    expect((await expectFilingFresh(t, id))?.companyName).toBe(vendor.name);
    await confirm(browser, id);
    expect(await holdsOf(vendor.no)).toEqual([]);
    expect(await paying(vendor.no)).toMatchObject({ outcome: "allowed" });
    const [row] = await rowsOf(id, "document.confirmed");
    expect(row?.changes).toMatchObject({
      vendorNo: vendor.no,
      bankCheck: "match",
    });
    expect((await eventsOf(id)).map((event) => event.vendorNo)).toEqual([
      vendor.no,
    ]);
    // The cabinet files it under the vendor, not under Spectra, whom it is made out to.
    expect(await expectFilingFresh(t, id)).toMatchObject({
      companyName: vendor.name,
      customerNo: null,
    });
  });

  it("holds the vendor's payments when the confirmed account is another one (E2E #4)", async () => {
    const { browser, id, number, vendor } = await fromVendor(
      { bankAccountNo: CHANGED.bankAccountNo },
      newVendor(),
    );
    const told = await decide(browser, id, vendor.no);
    expect(told).toMatchObject({
      check: { outcome: "differs", differingFields: ["bankAccountNo"] },
      openHolds: 0,
    });
    // Saying whose paper it is holds nothing yet: the person has not confirmed the paper.
    expect(await holdsOf(vendor.no)).toEqual([]);
    expect(await paying(vendor.no)).toMatchObject({ outcome: "allowed" });

    await confirm(browser, id);
    const holds = await holdsOf(vendor.no);
    expect(holds).toHaveLength(1);
    expect(holds[0]).toMatchObject({
      status: "open",
      source: "vendor-pi",
      sourceRef: number,
      changedByUserId: browser.session.user.id,
      differingFields: ["bankAccountNo"],
    });
    expect(await paying(vendor.no)).toMatchObject({
      outcome: "refused",
      rule: "bank-detail-hold",
    });
    expect((await viewOf(browser, id)).openHolds).toBe(1);
    const [row] = await rowsOf(id, "document.confirmed");
    expect(row?.changes).toMatchObject({
      vendorNo: vendor.no,
      bankCheck: "differs",
    });
  });

  it("compares what a person typed, and notes one that is not the one the page prints", async () => {
    const { browser, id, vendor, account } = await fromVendor({
      bankAccountNo: CHANGED.bankAccountNo,
      iban: null,
    });
    const told = await decide(browser, id, vendor.no, {
      bankAccountNo: typed(account.bankAccountNo.replace(/(.{4})/g, "$1 ")),
      iban: NONE,
    });
    expect(told.check).toEqual({ outcome: "match", differingFields: [] });
    expect(told.details.map(({ key, given }) => [key, given])).toEqual([
      ["bankAccountNo", "TYPED"],
      ["swiftCode", "READ"],
      ["iban", "NONE"],
    ]);
    const [row] = await rowsOf(id, "document.payee-decided");
    // The whole row, so that nothing else can stand in it: no number, and nothing that was typed.
    expect(row?.changes).toEqual({
      documentId: id,
      issuer: "VENDOR",
      suggested: "VENDOR",
      vendorNo: vendor.no,
      accountNoHow: "TYPED_OVER",
      swiftHow: "READ",
      ibanHow: "NONE",
      bankCheck: "match",
      documentVersion: told.documentVersion,
      demoSession: true,
    });
    expect(row?.ip).toBeTruthy();
  });

  it("writes every change of a decision: how a number was given, the number, and the vendor", async () => {
    const { browser, id, vendor, account } = await fromVendor();
    const other = newVendor().vendor;
    const same = typed(account.bankAccountNo);
    const changed = typed(CHANGED.bankAccountNo);
    const steps = [
      await decide(browser, id, vendor.no),
      await decide(browser, id, vendor.no, { bankAccountNo: same }),
      await decide(browser, id, vendor.no, { bankAccountNo: changed }),
      await decide(browser, id, other.no, { bankAccountNo: changed }),
    ];
    const [first] = steps;
    expect(steps.map((step) => step.documentVersion)).toEqual(
      steps.map((_step, at) => (first?.documentVersion ?? NaN) + at),
    );
    const rows = await rowsOf(id, "document.payee-decided");
    expect(rows.map((row) => row.changes)).toMatchObject([
      { vendorNo: vendor.no, accountNoHow: "READ", bankCheck: "match" },
      { vendorNo: vendor.no, accountNoHow: "TYPED", bankCheck: "match" },
      { vendorNo: vendor.no, accountNoHow: "TYPED_OVER", bankCheck: "differs" },
      { vendorNo: other.no, accountNoHow: "TYPED_OVER", bankCheck: "differs" },
    ]);
  });

  it("takes none for a detail the page may print, and notes it apart from one it does not", async () => {
    const { browser, id, vendor } = await fromVendor({
      bankAccountNo: "ending 4567",
      iban: null,
    });
    const [account] = (await viewOf(browser, id)).details;
    expect(account).toMatchObject({
      key: "bankAccountNo",
      found: "unclear",
      page: 1,
      value: null,
    });
    const { documentVersion } = await viewOf(browser, id);
    const asPrinted = decision(documentVersion, vendor.no, { iban: NONE });
    const refused = await put(browser, id, asPrinted);
    expect(problemsOf(refused)).toEqual([
      { path: "details.bankAccountNo", message: "detail_not_read" },
    ]);
    await decide(browser, id, vendor.no, { bankAccountNo: NONE, iban: NONE });
    const [row] = await rowsOf(id, "document.payee-decided");
    expect(row?.changes).toMatchObject({
      accountNoHow: "NONE_OVER",
      swiftHow: "READ",
      ibanHow: "NONE",
    });
  });

  it("says that a paper without a payment box carries no details, and holds nothing", async () => {
    const { browser, id, vendor } = await fromVendor({
      bankAccountNo: null,
      swiftCode: null,
      iban: null,
    });
    const told = await decide(browser, id, vendor.no, {
      bankAccountNo: NONE,
      swiftCode: NONE,
      iban: NONE,
    });
    expect(told.check).toEqual({ outcome: "no-details", differingFields: [] });
    await confirm(browser, id);
    expect(await holdsOf(vendor.no)).toEqual([]);
    const [row] = await rowsOf(id, "document.confirmed");
    expect(row?.changes).toMatchObject({ bankCheck: "no-details" });
  });

  it("answers everything that is wrong with the details at once, and repeats none of them", async () => {
    const { browser, id, vendor } = await fromVendor({ iban: null });
    const { documentVersion } = await viewOf(browser, id);
    const res = await put(
      browser,
      id,
      decision(documentVersion, vendor.no, {
        bankAccountNo: typed("not-an-account"),
        swiftCode: NONE,
        iban: READ,
      }),
    );
    expect(res.status).toBe(400);
    expect(problemsOf(res)).toEqual([
      { path: "details.bankAccountNo", message: "bad_format" },
      { path: "details.swiftCode", message: "detail_printed" },
      { path: "details.iban", message: "detail_not_read" },
    ]);
    expect(res.text).not.toContain("not-an-account");
    expect((await viewOf(browser, id)).decision).toBeNull();
  });

  it("finds a vendor by its number only", async () => {
    // A vendor whose whole name fits where a number goes, so only the rule keeps it out.
    const named = dataset.vendors.findIndex(({ name }) => name.length <= 20);
    const { browser, id, vendor } = await fromVendor({}, vendorAt(named));
    const { documentVersion } = await viewOf(browser, id);
    for (const nobody of ["V-NOBODY", vendor.name]) {
      const res = await put(browser, id, decision(documentVersion, nobody));
      expect(res.status, nobody).toBe(400);
      expect(problemsOf(res)).toEqual([
        { path: "vendorNo", message: "vendor_not_found" },
      ]);
    }
  });

  // ---- what is stored about a vendor ----------------------------------------------------------

  it("stores a vendor's details from its record when it is first met, and trusts no account that turns up there later", async () => {
    const { browser, id, vendor, account } = await fromVendor(
      CHANGED,
      newVendor(),
    );
    const stored = () =>
      prismaOf(t).vendorBankBaseline.findMany({
        where: { vendorNo: vendor.no },
      });
    expect(await stored()).toEqual([]);
    await decide(browser, id, vendor.no);
    expect((await stored()).map((row) => row.accountCode)).toEqual([
      account.code,
    ]);
    // Both rows say who did it and from where: the decision, and what it stored on the way.
    const [decided] = await rowsOf(id, "document.payee-decided");
    const [recorded] = await rowsOf(
      `${vendor.no}/${account.code}`,
      "governance.bank-baseline.recorded",
    );
    expect(recorded).toMatchObject({
      actor: { kind: "user", userId: browser.session.user.id, role: "SUPPORT" },
      ip: decided?.ip,
      traceId: decided?.traceId,
    });

    // Somebody now adds the paper's account to the vendor's record.
    const reader = t.app.get<MasterDataReader>(MASTER_DATA_READER);
    vi.spyOn(reader, "vendorBankAccounts").mockResolvedValue([
      account,
      { ...account, ...CHANGED, code: "NEW" },
    ]);
    const again = await decide(browser, id, vendor.no, {
      bankAccountNo: typed(CHANGED.bankAccountNo),
    });
    expect(again.check?.outcome).toBe("differs");
    expect((await stored()).map((row) => row.accountCode)).toEqual([
      account.code,
    ]);
  });

  // ---- one decision, one hold --------------------------------------------------------------------

  it("writes the same decision once, whatever version it was sent for, and refuses another one from an old page", async () => {
    const { browser, id, vendor } = await fromVendor();
    const { documentVersion } = await viewOf(browser, id);
    const body = decision(documentVersion, vendor.no);
    const first = await put(browser, id, body);
    const second = await put(browser, id, body);
    expect([first.status, second.status]).toEqual([200, 200]);
    expect(second.body).toEqual(first.body);
    expect(await rowsOf(id, "document.payee-decided")).toHaveLength(1);

    const stale = await put(
      browser,
      id,
      decision(documentVersion, vendor.no, {
        iban: typed(CHANGED.iban),
      }),
    );
    expect(stale.status).toBe(409);
    expect(problemsOf(stale)).toEqual([
      { path: "documentVersion", message: "stale" },
    ]);
  });

  it("opens one hold for two presses of Confirm, and for a second confirm after a reopen", async () => {
    const { browser, id, vendor } = await fromVendor(
      { bankAccountNo: CHANGED.bankAccountNo },
      newVendor(),
    );
    const { documentVersion } = await decide(browser, id, vendor.no);
    const presses = await Promise.all([
      h.postConfirm(browser, id, documentVersion),
      h.postConfirm(browser, id, documentVersion),
    ]);
    expect(presses.map((res) => res.status)).toEqual([200, 200]);
    expect(await holdsOf(vendor.no)).toHaveLength(1);

    const { documentVersion: confirmed } = await viewOf(browser, id);
    const reopened = await h.postReopen(browser, id, confirmed);
    expect(reopened.status, JSON.stringify(reopened.body)).toBe(200);
    // Reopening a paper frees no payment, and forgets no decision.
    expect(await viewOf(browser, id)).toMatchObject({
      decision: { issuer: "VENDOR", vendorNo: vendor.no },
      left: false,
      openHolds: 1,
    });
    await confirm(browser, id);
    expect(await holdsOf(vendor.no)).toHaveLength(1);
  });

  it("never confirms a paper without its hold, nor holds for a paper that was not confirmed", async () => {
    const { browser, id, vendor } = await fromVendor(
      { bankAccountNo: CHANGED.bankAccountNo },
      newVendor(),
    );
    const { documentVersion } = await decide(browser, id, vendor.no);
    vi.spyOn(
      t.app.get(DocumentReviewAuditor),
      "documentConfirmed",
    ).mockRejectedValueOnce(new Error("Synthetic: the audit row fails."));
    const failed = await h.postConfirm(browser, id, documentVersion);
    expect(failed.status).toBe(500);
    expect(await holdsOf(vendor.no)).toEqual([]);
    expect((await h.fieldsOf(browser, id)).status).toBe("NEEDS_REVIEW");
    await confirm(browser, id);
    expect(await holdsOf(vendor.no)).toHaveLength(1);
  });

  // ---- the decision and its document ---------------------------------------------------------------

  it("asks about a proforma invoice only, and counts a decision again when the type comes back", async () => {
    const { browser, id, vendor } = await fromVendor();
    const { documentVersion } = await decide(browser, id, vendor.no);
    const away = await putType(browser, id, "SALES_INVOICE", documentVersion);
    const view = await call(t, browser, "get", documentPayeePath(id));
    expect(view.status).toBe(409);
    const change = await put(browser, id, {
      issuer: "OWN",
      documentVersion: away.documentVersion,
    });
    expect(change.status).toBe(409);
    for (const res of [view, change]) {
      expect(problemsOf(res)).toEqual([
        { path: "document", message: "payee_not_asked" },
      ]);
    }
    expect((await expectFilingFresh(t, id))?.companyName).not.toBe(vendor.name);

    await putType(browser, id, "PROFORMA_INVOICE", away.documentVersion);
    expect(await viewOf(browser, id)).toMatchObject({
      decision: { issuer: "VENDOR", vendorNo: vendor.no },
      left: false,
    });
    expect((await expectFilingFresh(t, id))?.companyName).toBe(vendor.name);
  });

  it("goes with the content of a deleted document", async () => {
    const { browser, id, vendor } = await fromVendor();
    await decide(browser, id, vendor.no);
    const rows = () =>
      prismaOf(t).documentPayee.count({ where: { documentId: id } });
    expect(await rows()).toBe(1);
    const deleted = await call(t, browser, "delete", documentPath(id), {
      csrf: true,
    });
    expect(deleted.status, JSON.stringify(deleted.body)).toBe(200);
    expect(await rows()).toBe(0);
  });

  // ---- who may, and what nobody sees ----------------------------------------------------------------

  it("answers the person who sent the paper, and nobody else", async () => {
    const { browser, id, vendor } = await fromVendor();
    const { documentVersion } = await viewOf(browser, id);
    const body = decision(documentVersion, vendor.no);
    const path = documentPayeePath(id);
    expect((await call(t, null, "get", path)).status).toBe(401);
    expect((await put(null, id, body)).status).toBe(401);
    expect((await call(t, browser, "put", path, { body })).status).toBe(403);

    const other = await demoSignIn(t, "SUPPORT");
    expect((await call(t, other, "get", path)).status).toBe(404);
    expect((await put(other, id, body)).status).toBe(404);
    // Finance may read documents and never decides one; Warehouse may not see a paper with prices.
    expect((await call(t, finance, "get", path)).status).toBe(404);
    expect((await put(finance, id, body)).status).toBe(403);
    const warehouse = await demoSignIn(t, "WAREHOUSE");
    expect((await call(t, warehouse, "get", path)).status).toBe(403);
    expect((await viewOf(browser, id)).decision).toBeNull();
  });

  it("puts no bank detail in an answer, an audit row, an event, a table or a log", async () => {
    const { browser, id, vendor } = await fromVendor(CHANGED, newVendor());
    const { documentVersion } = await viewOf(browser, id);
    const refused = await put(
      browser,
      id,
      decision(documentVersion, vendor.no, { iban: NONE }),
    );
    expect(refused.status).toBe(400);
    const answers = [
      refused.text,
      JSON.stringify(
        await decide(browser, id, vendor.no, {
          bankAccountNo: typed(CHANGED.bankAccountNo),
        }),
      ),
    ];
    const { documentVersion: decided } = await viewOf(browser, id);
    answers.push((await h.postConfirm(browser, id, decided)).text);
    answers.push(JSON.stringify(await viewOf(browser, id)));

    const db = prismaOf(t);
    const tables = await Promise.all([
      db.documentPayee.findMany(),
      db.vendorBankHold.findMany(),
      db.vendorBankBaseline.findMany(),
      db.outboxEvent.findMany(),
      db.documentFiling.findMany(),
      db.documentField.findMany(),
    ]);
    expect(t.logLines().length).toBeGreaterThan(0);
    const everywhere = [
      ...answers,
      JSON.stringify(tables, (_key, value: unknown) =>
        typeof value === "bigint" ? value.toString() : value,
      ),
      JSON.stringify(await auditEvents(t)),
      JSON.stringify(t.logLines()),
    ];
    expect(everywhere.join()).toContain(vendor.no);
    for (const secret of Object.values(CHANGED)) {
      for (const text of everywhere) {
        expect(text.includes(secret), secret).toBe(false);
      }
    }
  });
});
